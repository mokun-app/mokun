import { describe, expect, it } from "vitest";
import {
  exploreBudgetLimit,
  isExploreOnlyBatch,
  isExploreOnlyCall,
  isBudgetNeutralBatch,
  nextExploreOnlyTurns
} from "./explore-budget-policy.js";
import { isWorkspaceDiscoveryToolName } from "./tool-progress-classes.js";
import { buildExploreRecoveryMode, refusalFromMode } from "../policy/recovery/recovery-mode.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";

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
    expect(exploreBudgetLimit("change")).toBe(exploreBudgetLimit());
    expect(exploreBudgetLimit("investigate")).toBeGreaterThan(exploreBudgetLimit() + 1);
    const investigate = buildExploreRecoveryMode(6, "investigate");
    expect(investigate.requiredNextAction).toBe("answer_from_reasoning");
    expect(renderBlockedRefusal(refusalFromMode(investigate))).toContain("findings");
  });

  it("raises explore/no-mutate budgets for capable serving", () => {
    expect(exploreBudgetLimit("change", "local_capable")).toBeGreaterThan(exploreBudgetLimit());
    expect(exploreBudgetLimit("change", "hosted")).toBeGreaterThan(
      exploreBudgetLimit("change", "local_capable")
    );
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
