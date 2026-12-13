import { describe, expect, it } from "vitest";
import { renderRunControlState } from "./run-controls-render.js";
import {
  EXPLORE_THINKING_DEMOTE_AFTER,
  MAX_EXPLORE_ONLY_TURNS,
  MAX_EXPLORE_ONLY_TURNS_INVESTIGATE,
  exploreBudgetLimit,
  buildExploreThinkingDemoteAdvisory,
  isExploreOnlyBatch,
  isExploreOnlyCall,
  isBudgetNeutralBatch,
  nextExploreOnlyTurns,
  dueExplorationVoices,
  settleExplorationLatches,
  shouldDemoteThinkingForExplore,
  EXPLORATION_VOICE_ORDER,
  type ExplorationFacts,
  type LatchedExplorationVoice
} from "./explore-budget-policy.js";
import { isWorkspaceDiscoveryToolName } from "./tool-progress-classes.js";
import { buildExploreRecoveryMode, refusalFromMode } from "./recovery-mode.js";
import { renderBlockedRefusal } from "../steering-render.js";

describe("explore-budget-policy", () => {
  it("does not count a chain of computing run_analysis calls as exploring", () => {
    const analysis = (args: Record<string, unknown>) => [
      {
        id: "a",
        type: "function" as const,
        function: { name: "run_analysis", arguments: JSON.stringify(args) }
      }
    ];
    expect(isExploreOnlyBatch(analysis({ path: "uploads/konto.csv" }), 0)).toBe(true);
    expect(
      isExploreOnlyBatch(analysis({ code: "result = df.groupby('Kategorie').sum()" }), 0)
    ).toBe(false);
  });

  it("detects explore-only batches including skeleton/symbol reads", () => {
    const calls = [
      {
        id: "1",
        type: "function" as const,
        function: { name: "workspace_read_skeleton", arguments: "{}" }
      },
      {
        id: "2",
        type: "function" as const,
        function: { name: "workspace_search", arguments: "{}" }
      }
    ];
    expect(isExploreOnlyBatch(calls, 0)).toBe(true);
    expect(isExploreOnlyBatch(calls, 1)).toBe(false);
    expect(isWorkspaceDiscoveryToolName("workspace_read_symbol")).toBe(true);
    expect(isWorkspaceDiscoveryToolName("workspace_replace")).toBe(false);
  });

  it("does not treat write/verify batches as explore-only", () => {
    const calls = [
      {
        id: "1",
        type: "function" as const,
        function: { name: "workspace_read", arguments: "{}" }
      },
      {
        id: "2",
        type: "function" as const,
        function: { name: "workspace_replace", arguments: "{}" }
      }
    ];
    expect(isExploreOnlyBatch(calls, 0)).toBe(false);
  });

  it("treats read+shell_exec as not explore-only", () => {
    const calls = [
      {
        id: "1",
        type: "function" as const,
        function: { name: "workspace_read", arguments: "{}" }
      },
      {
        id: "2",
        type: "function" as const,
        function: { name: "shell_exec", arguments: '{"command":"npx tsc --noEmit"}' }
      }
    ];
    expect(isExploreOnlyBatch(calls, 0)).toBe(false);
  });

  it("increments and resets explore turns", () => {
    expect(nextExploreOnlyTurns(2, true, 0)).toBe(3);
    expect(nextExploreOnlyTurns(2, false, 0)).toBe(0);
    expect(nextExploreOnlyTurns(2, true, 1)).toBe(0);
  });

  it("steers at the configured limit", () => {
    expect(exploreBudgetLimit("change")).toBe(MAX_EXPLORE_ONLY_TURNS);
    expect(exploreBudgetLimit("investigate")).toBe(MAX_EXPLORE_ONLY_TURNS_INVESTIGATE);
    expect(MAX_EXPLORE_ONLY_TURNS_INVESTIGATE).toBeGreaterThan(MAX_EXPLORE_ONLY_TURNS + 1);
    const investigate = buildExploreRecoveryMode(6, "investigate");
    expect(investigate.requiredNextAction).toBe("answer_from_reasoning");
    expect(renderBlockedRefusal(refusalFromMode(investigate))).toContain("findings");
  });

  it("raises explore/no-mutate budgets for capable serving", () => {
    expect(exploreBudgetLimit("change", "local_capable")).toBeGreaterThan(MAX_EXPLORE_ONLY_TURNS);
    expect(exploreBudgetLimit("change", "hosted")).toBeGreaterThan(
      exploreBudgetLimit("change", "local_capable")
    );
  });

  it("demotes thinking after a short explore streak", () => {
    expect(shouldDemoteThinkingForExplore(EXPLORE_THINKING_DEMOTE_AFTER - 1)).toBe(false);
    expect(shouldDemoteThinkingForExplore(EXPLORE_THINKING_DEMOTE_AFTER)).toBe(true);
    const message = renderRunControlState(buildExploreThinkingDemoteAdvisory(2), "verbose");
    expect(message).toContain("EXPLORE → ACT");
    expect(message).not.toContain("/no_think");
    expect(message).toContain("edit a known path");
    expect(message).not.toContain("or answer");
  });

  it("projects one next action from the explore recovery", () => {
    const changeMode = buildExploreRecoveryMode(6, "change");
    expect(changeMode.requiredNextAction).toBe("write_known_path");
    expect(changeMode.allowedToolFamilies).toEqual(["workspace write"]);
    expect(buildExploreRecoveryMode(6, "investigate").requiredNextAction).toBe(
      "answer_from_reasoning"
    );
  });
});

describe("explore transport parity", () => {
  const shellCall = (command: string) => ({
    id: "s1",
    type: "function" as const,
    function: { name: "shell_exec", arguments: JSON.stringify({ command }) }
  });

  it("counts an in-workspace shell dump as explore, so the budget cannot be re-spelled", () => {
    expect(isExploreOnlyCall(shellCall("cat src/middleware.ts"))).toBe(true);
    expect(isExploreOnlyCall(shellCall("head -n 40 src/lib/session.ts"))).toBe(true);
    expect(isExploreOnlyBatch([shellCall("cat src/middleware.ts")], 0)).toBe(true);
  });

  it("leaves real shell work outside the explore budget", () => {
    expect(isExploreOnlyCall(shellCall("npx tsc --noEmit"))).toBe(false);
    expect(isExploreOnlyCall(shellCall("npm run dev"))).toBe(false);
  });
});

describe("high-rung locate tools are budgeted as discovery", () => {
  const call = (name: string) => ({
    id: "x",
    type: "function" as const,
    function: { name, arguments: "{}" }
  });

  it("counts knowledge and structural search as explore", () => {
    for (const name of ["search_project_knowledge", "workspace_search_structural"]) {
      expect(isWorkspaceDiscoveryToolName(name)).toBe(true);
      expect(isExploreOnlyBatch([call(name)], 0)).toBe(true);
    }
  });
});

describe("budget-neutral batches", () => {
  const call = (name: string, args = "{}") => ({
    id: name,
    type: "function" as const,
    function: { name, arguments: args }
  });

  it("treats waiting on a background task and asking the user as neither progress nor stalling", () => {
    expect(isBudgetNeutralBatch([call("shell_wait", '{"task_id":"shell_1"}')], 0)).toBe(true);
    expect(isBudgetNeutralBatch([call("shell_read", '{"task_id":"shell_1"}')], 0)).toBe(true);
    expect(isBudgetNeutralBatch([call("shell_kill", '{"task_id":"shell_1"}')], 0)).toBe(true);
    expect(isBudgetNeutralBatch([call("request_user_input")], 0)).toBe(true);
    // Real work is not neutral — it still moves the budgets.
    expect(isBudgetNeutralBatch([call("shell_exec", '{"command":"ls"}')], 0)).toBe(false);
    expect(isBudgetNeutralBatch([call("workspace_read", '{"path":"a.ts"}')], 0)).toBe(false);
    // A mixed batch is only neutral if EVERY call is.
    expect(isBudgetNeutralBatch([call("shell_wait"), call("shell_exec")], 0)).toBe(false);
    expect(isBudgetNeutralBatch([], 0)).toBe(false);
    expect(isBudgetNeutralBatch([call("shell_wait")], 1)).toBe(false);
  });

  it("classifies canonical shell_task calls like the legacy handler they resolve to", () => {
    for (const action of ["wait", "read", "kill"]) {
      expect(
        isBudgetNeutralBatch(
          [call("shell_task", JSON.stringify({ action, task_id: "shell_1" }))],
          0
        )
      ).toBe(true);
    }
    // stdin drives the task and list is a browse — neither is collecting a result.
    expect(
      isBudgetNeutralBatch([call("shell_task", '{"action":"stdin","task_id":"shell_1"}')], 0)
    ).toBe(false);
    expect(isBudgetNeutralBatch([call("shell_task", '{"action":"list"}')], 0)).toBe(false);
    expect(isBudgetNeutralBatch([call("shell_task", "{}")], 0)).toBe(false);
  });
});

// One exploration owner — two voices, one precedence order, at most one speaks
// per batch.
describe("exploration ladder", () => {
  const quiet: ExplorationFacts = {
    verdictActs: true,
    modelTextHeuristics: true,
    exhausted: false,
    exploreTurns: 0,
    latched: new Set()
  };

  it("lists due voices in the one precedence order", () => {
    const due = dueExplorationVoices({ ...quiet, exhausted: true, exploreTurns: 2 });
    expect(due).toEqual(["explore_exhausted", "thinking_demote"]);
    expect(
      due.every(
        (v, i) =>
          i === 0 ||
          EXPLORATION_VOICE_ORDER.indexOf(due[i - 1]!) < EXPLORATION_VOICE_ORDER.indexOf(v)
      )
    ).toBe(true);
    expect(dueExplorationVoices(quiet)).toEqual([]);
  });

  it("capable/hosted regime: heuristic voices stay silent", () => {
    // verdict allow + no model-text heuristics = the capable/hosted shape.
    const capable = { ...quiet, verdictActs: false, modelTextHeuristics: false };
    expect(dueExplorationVoices({ ...capable, exhausted: true, exploreTurns: 3 })).toEqual([]);
  });
});

describe("thinking demote is deferred, not lost", () => {
  it("speaks on a later batch when a stronger voice outranked it, once per streak", () => {
    const latched = new Set<LatchedExplorationVoice>();
    const base = {
      verdictActs: true,
      modelTextHeuristics: true,
      exhausted: false,
      latched
    };
    // Batch 1: exhausted and demote both due — exhausted speaks first.
    expect(dueExplorationVoices({ ...base, exhausted: true, exploreTurns: 2 })).toEqual([
      "explore_exhausted",
      "thinking_demote"
    ]);
    // Batch 2: still streaking — demote is still due (it was never spoken).
    expect(dueExplorationVoices({ ...base, exploreTurns: 3 })).toEqual(["thinking_demote"]);
    latched.add("thinking_demote");
    expect(dueExplorationVoices({ ...base, exploreTurns: 4 })).toEqual([]);
    // Streak broken: the latch clears for the next streak.
    settleExplorationLatches(latched, { exploreTurns: 0 });
    expect(latched.size).toBe(0);
  });
});
