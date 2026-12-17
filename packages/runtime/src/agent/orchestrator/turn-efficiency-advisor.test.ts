import { describe, expect, it } from "vitest";
import {
  createTurnEfficiencyState,
  extractReadSubjectsFromToolCalls,
  observeTurnEfficiency
} from "./turn-efficiency-advisor.js";
import { LoopTurnContext } from "./loop-turn-context.js";

const named = (names: readonly string[]) => names.map((name) => ({ name }));

function run(
  state: ReturnType<typeof createTurnEfficiencyState>,
  turns: string[][]
): NonNullable<ReturnType<typeof observeTurnEfficiency>>[] {
  return turns
    .map((names) => observeTurnEfficiency(state, named(names)))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));
}

describe("observeTurnEfficiency — batching", () => {
  it("names the habit after several single read-only turns", () => {
    // Sequential single-read shape: many turns with exactly one call.
    const messages = run(createTurnEfficiencyState(), [
      ["workspace_read"],
      ["workspace_read"],
      ["workspace_ls"],
      ["workspace_read"]
    ]);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.kind).toBe("advisory");
    expect(messages[0]!.summary).toContain("batch reads");
    expect(messages[0]!.requiredNextAction).toMatch(/ONE turn|parallel/i);
  });

  it("says nothing when the model already batches", () => {
    expect(
      run(createTurnEfficiencyState(), [
        ["workspace_read", "workspace_read"],
        ["workspace_read", "workspace_ls"],
        ["workspace_read", "workspace_read"],
        ["workspace_read", "workspace_ls"]
      ])
    ).toEqual([]);
  });

  it("does not count single WRITE turns — batching writes is not the advice", () => {
    expect(
      run(createTurnEfficiencyState(), [
        ["workspace_create"],
        ["workspace_create"],
        ["workspace_create"],
        ["workspace_create"],
        ["workspace_create"]
      ])
    ).toEqual([]);
  });

  it("resets the streak when real work happens in between", () => {
    expect(
      run(createTurnEfficiencyState(), [
        ["workspace_read"],
        ["workspace_read"],
        ["workspace_create"],
        ["workspace_read"],
        ["workspace_read"]
      ])
    ).toEqual([]);
  });

  it("advises at most once per run", () => {
    const state = createTurnEfficiencyState();
    const reads = Array.from({ length: 12 }, () => ["workspace_read"]);
    expect(run(state, reads)).toHaveLength(1);
  });
});

describe("observeTurnEfficiency — research burst", () => {
  it("flags searching without producing anything", () => {
    const messages = run(
      createTurnEfficiencyState(),
      Array.from({ length: 6 }, () => ["web_search"])
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]!.summary).toContain("research without output");
  });

  it("stays quiet once something has been produced", () => {
    const state = createTurnEfficiencyState();
    observeTurnEfficiency(state, named(["workspace_create"]));
    expect(
      run(
        state,
        Array.from({ length: 9 }, () => ["web_search"])
      )
    ).toEqual([]);
  });

  it("stays quiet when the text answer is the deliverable", () => {
    const state = createTurnEfficiencyState();
    const advice = Array.from({ length: 10 }, () =>
      observeTurnEfficiency(state, named(["web_search"]), { answerIsDeliverable: true })
    ).filter(Boolean);
    expect(advice).toEqual([]);
  });

  it("treats a non-research turn as breaking the burst", () => {
    expect(
      run(createTurnEfficiencyState(), [
        ["web_search"],
        ["web_search"],
        ["web_search"],
        ["workspace_ls"],
        ["web_search"],
        ["web_search"]
      ])
    ).toEqual([]);
  });

  it("reports the research burst before the batching habit", () => {
    const messages = run(
      createTurnEfficiencyState(),
      Array.from({ length: 8 }, () => ["web_search"])
    );
    expect(messages[0]!.summary).toContain("research without output");
  });

  it("ignores turns with no tool calls", () => {
    const state = createTurnEfficiencyState();
    observeTurnEfficiency(state, named(["workspace_read"]));
    observeTurnEfficiency(state, named([]));
    expect(state.consecutiveSingleReadTurns).toBe(0);
  });

  it("stays quiet when productive recovery momentum is already present", () => {
    const state = createTurnEfficiencyState();
    const loopCtx = new LoopTurnContext();
    loopCtx.steering.noteProductiveTurn(true);
    const messages = Array.from({ length: 8 }, () =>
      observeTurnEfficiency(state, named(["web_search"]), { loopCtx })
    ).filter(Boolean);
    expect(messages).toEqual([]);
  });
});

describe("observeTurnEfficiency — outcome-aware batching (Workstream E)", () => {
  it("stays quiet longer when each single read covers a new path", () => {
    const state = createTurnEfficiencyState();
    const paths = ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"];
    const early = paths.map((path) =>
      observeTurnEfficiency(state, named(["workspace_read"]), { readSubjects: [path] })
    );
    expect(early.every((m) => m === undefined)).toBe(true);
    expect(state.consecutiveSingleReadTurns).toBe(5);
    expect(state.streakReadSubjects).toHaveLength(5);
  });

  it("fires at the expanding limit even when subjects keep changing", () => {
    const state = createTurnEfficiencyState();
    const paths = Array.from({ length: 6 }, (_, i) => `f${i}.ts`);
    const messages = paths
      .map((path) =>
        observeTurnEfficiency(state, named(["workspace_read"]), { readSubjects: [path] })
      )
      .filter(Boolean);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.summary).toContain("batch reads");
  });

  it("fires early when the same path is re-read (stagnant window)", () => {
    const state = createTurnEfficiencyState();
    const fired = Array.from({ length: 3 }, () =>
      observeTurnEfficiency(state, named(["workspace_read"]), { readSubjects: ["same.ts"] })
    ).filter(Boolean);
    expect(fired).toHaveLength(1);
    expect(state.streakReadSubjects).toEqual(["same.ts"]);
  });

  it("treats update_todo_list as research progress", () => {
    const state = createTurnEfficiencyState();
    observeTurnEfficiency(state, named(["update_todo_list"]));
    expect(state.producedAnything).toBe(true);
    expect(
      Array.from({ length: 9 }, () => observeTurnEfficiency(state, named(["web_search"]))).filter(
        Boolean
      )
    ).toEqual([]);
  });
});

describe("observeTurnEfficiency — what counts as produced", () => {
  it("ignores a refused write, a workplan status read and a pure computation", () => {
    const state = createTurnEfficiencyState();
    observeTurnEfficiency(state, [{ name: "workspace_create", arguments: "{}", neverRan: true }]);
    observeTurnEfficiency(state, [{ name: "workplan", arguments: '{"action":"status"}' }]);
    observeTurnEfficiency(state, [{ name: "run_analysis", arguments: '{"code":"1+1"}' }]);
    expect(state.producedAnything).toBe(false);
  });

  it("counts a ran write and a plan change", () => {
    const first = createTurnEfficiencyState();
    observeTurnEfficiency(first, [{ name: "workspace_create", arguments: "{}" }]);
    expect(first.producedAnything).toBe(true);
    const second = createTurnEfficiencyState();
    observeTurnEfficiency(second, [{ name: "workplan", arguments: '{"action":"add_step"}' }]);
    expect(second.producedAnything).toBe(true);
  });
});

describe("extractReadSubjectsFromToolCalls", () => {
  it("pulls path/query subjects from read-only calls", () => {
    expect(
      extractReadSubjectsFromToolCalls([
        { name: "workspace_read", arguments: '{"path":"src/a.ts"}' },
        { name: "workspace_search", arguments: '{"query":"threshold"}' },
        { name: "workspace_create", arguments: '{"path":"out.ts"}' }
      ])
    ).toEqual(["src/a.ts", "threshold"]);
  });

  it("skips unparseable or empty args", () => {
    expect(
      extractReadSubjectsFromToolCalls([
        { name: "workspace_read", arguments: "{" },
        { name: "workspace_read", arguments: "{}" }
      ])
    ).toEqual([]);
  });

  it("encodes line windows so pagination is a distinct subject", () => {
    expect(
      extractReadSubjectsFromToolCalls([
        { name: "workspace_read", arguments: '{"path":"src/a.ts","offset":1,"limit":50}' },
        { name: "workspace_read", arguments: '{"path":"src/a.ts","offset":51,"limit":50}' }
      ])
    ).toEqual(["src/a.ts@slice:1:50", "src/a.ts@slice:51:50"]);
  });

  it("combines path with query so scoped searches stay distinct", () => {
    expect(
      extractReadSubjectsFromToolCalls([
        { name: "workspace_search", arguments: '{"path":"src","query":"handleClick"}' }
      ])
    ).toEqual(["src#handleClick"]);
  });

  it("treats shell pager dumps as path subjects", () => {
    expect(
      extractReadSubjectsFromToolCalls([
        { name: "shell_exec", arguments: '{"command":"cat src/a.ts"}' }
      ])
    ).toEqual(["src/a.ts"]);
  });
});
