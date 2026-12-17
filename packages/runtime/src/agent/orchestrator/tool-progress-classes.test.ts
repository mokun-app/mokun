import { describe, expect, it } from "vitest";
import { FILE_WRITE_TOOLS, TOOL_EFFECTS } from "../../tools/tool-effects.js";
import {
  batchClosesTurn,
  batchCountsAsMomentum,
  batchMadeWorkspaceProgress,
  countsAsEfficiencyProgress,
  countsAsMomentumProductive,
  isWorkspaceDiscoveryCall,
  isWorkspaceDiscoveryToolName,
  isResearchToolName
} from "./tool-progress-classes.js";

describe("tool-progress-classes", () => {
  it("classifies read-only vs research vs progress without parallel Sets", () => {
    expect(isWorkspaceDiscoveryToolName("workspace_read")).toBe(true);
    expect(isResearchToolName("web_research_ledger")).toBe(true);
  });

  it("classifies every locate tool as discovery, CodeGraph under any server prefix", () => {
    for (const name of [
      "workspace_read_skeleton",
      "workspace_read_symbol",
      "workspace_search_structural",
      "workspace_find_references",
      "project_map",
      "codegraph_impact",
      "mcp__codegraph__codegraph_explore"
    ]) {
      expect(isWorkspaceDiscoveryToolName(name)).toBe(true);
    }
    expect(isWorkspaceDiscoveryToolName("web_search")).toBe(false);
    expect(isWorkspaceDiscoveryToolName("workspace_replace")).toBe(false);
  });

  it("counts run_analysis as discovery only as an overview, not when it runs a program", () => {
    expect(isWorkspaceDiscoveryCall("run_analysis", JSON.stringify({ path: "konto.csv" }))).toBe(
      true
    );
    expect(
      isWorkspaceDiscoveryCall("run_analysis", JSON.stringify({ code: "df['Betrag'].sum()" }))
    ).toBe(false);
    expect(
      isWorkspaceDiscoveryCall("run_analysis", JSON.stringify({ script: "artifacts/scripts/a.py" }))
    ).toBe(false);
    expect(isWorkspaceDiscoveryCall("workspace_read", "{}")).toBe(true);
    expect(isWorkspaceDiscoveryCall("workspace_replace", "{}")).toBe(false);
  });

  it("treats plan updates as efficiency progress but not momentum", () => {
    expect(countsAsEfficiencyProgress("update_todo_list", "{}")).toBe(true);
    expect(countsAsMomentumProductive("update_todo_list", "{}")).toBe(false);
  });

  it("treats verify as momentum but not efficiency progress", () => {
    expect(countsAsMomentumProductive("workspace_verify_project", "{}")).toBe(true);
    expect(countsAsEfficiencyProgress("workspace_verify_project", "{}")).toBe(false);
  });

  it("counts shell_start as efficiency progress only", () => {
    expect(countsAsEfficiencyProgress("shell_start", "{}")).toBe(true);
    expect(countsAsMomentumProductive("shell_start", "{}")).toBe(false);
    expect(countsAsMomentumProductive("shell_exec", "{}")).toBe(true);
  });
});

describe("batchCountsAsMomentum", () => {
  const shellCall = (id: string) => ({
    id,
    function: { name: "shell_exec" }
  });
  const readCall = (id: string) => ({
    id,
    function: { name: "workspace_read" }
  });
  const result = (id: string, content: string) => ({ id, content });

  it("counts a successful productive tool", () => {
    expect(batchCountsAsMomentum([shellCall("a")], [result("a", "tests passed")])).toBe(true);
  });

  it("does not count a failing productive tool (the Docker-burst shape)", () => {
    // Name-only counting kept momentum pinned here, which suppressed the
    // cycle guard while every shell call was failing.
    expect(batchCountsAsMomentum([shellCall("a")], [result("a", "Failed: ECONNREFUSED")])).toBe(
      false
    );
    // No output is not a failure (a mkdir that worked prints nothing) — the
    // same isToolError definition the loop counters use.
    expect(batchCountsAsMomentum([shellCall("a")], [result("a", "")])).toBe(true);
  });

  it("does not count read-only calls regardless of outcome", () => {
    expect(batchCountsAsMomentum([readCall("a")], [result("a", "file body")])).toBe(false);
  });

  it("counts the batch when a productive sibling succeeded", () => {
    expect(
      batchCountsAsMomentum(
        [shellCall("a"), readCall("b")],
        [result("a", "ok"), result("b", "body")]
      )
    ).toBe(true);
    expect(
      batchCountsAsMomentum(
        [shellCall("a"), readCall("b")],
        [result("a", "Failed: boom"), result("b", "body")]
      )
    ).toBe(false);
  });

  it("keeps a call without a result row productive (nothing contradicted it)", () => {
    expect(batchCountsAsMomentum([shellCall("a")], [])).toBe(true);
  });
});

describe("batchMadeWorkspaceProgress", () => {
  const call = (id: string, name: string) => ({ id, function: { name } });
  const result = (id: string, content: string) => ({ id, content });

  it("counts a successful workspace change or verifier, not a shell run or a read", () => {
    expect(
      batchMadeWorkspaceProgress([call("a", "workspace_replace")], [result("a", "replaced")])
    ).toBe(true);
    expect(
      batchMadeWorkspaceProgress([call("a", "workspace_verify_project")], [result("a", "passed")])
    ).toBe(true);
    expect(batchMadeWorkspaceProgress([call("a", "shell_exec")], [result("a", "ok")])).toBe(false);
    expect(batchMadeWorkspaceProgress([call("a", "workspace_read")], [result("a", "body")])).toBe(
      false
    );
  });

  it("does not count a failed change", () => {
    expect(
      batchMadeWorkspaceProgress([call("a", "workspace_replace")], [result("a", "Error: no match")])
    ).toBe(false);
  });
});

describe("batchClosesTurn", () => {
  const call = (id: string, name: string) => ({ id, function: { name } });
  const result = (id: string, content: string) => ({ id, content });
  const ok = JSON.stringify({ success: true });

  it("closes a batch of succeeded presentation-only calls", () => {
    expect(batchClosesTurn([call("a", "suggest_followups")], [result("a", ok)])).toBe(true);
  });

  it("keeps the loop going for an empty batch, a failure or a missing result", () => {
    expect(batchClosesTurn([], [])).toBe(false);
    expect(
      batchClosesTurn(
        [call("a", "suggest_followups")],
        [result("a", JSON.stringify({ success: false, error: "no suggestion" }))]
      )
    ).toBe(false);
    expect(batchClosesTurn([call("a", "suggest_followups")], [])).toBe(false);
  });

  it("keeps the loop going when any call is not presentation-only", () => {
    expect(
      batchClosesTurn(
        [call("a", "suggest_followups"), call("b", "workspace_read")],
        [result("a", ok), result("b", "body")]
      )
    ).toBe(false);
    expect(batchClosesTurn([call("a", "show_places")], [result("a", ok)])).toBe(false);
  });

  it("counts every writesFiles effects row without per-call variants as a workspace mutation", () => {
    expect(FILE_WRITE_TOOLS.size).toBeGreaterThan(0);
    for (const name of FILE_WRITE_TOOLS) {
      if (TOOL_EFFECTS[name]?.resolveCall) continue;
      expect(countsAsEfficiencyProgress(name, "{}"), name).toBe(true);
      expect(countsAsMomentumProductive(name, "{}"), name).toBe(true);
      const calls = [{ id: "c1", function: { name } }];
      expect(batchMadeWorkspaceProgress(calls, [{ id: "c1", content: "{}" }]), name).toBe(true);
    }
  });

  it("lets an artifact-only turn clear the research-without-output and momentum classes", () => {
    for (const name of ["create_artifact", "update_artifact", "save_project_document"]) {
      expect(countsAsEfficiencyProgress(name, "{}"), name).toBe(true);
      expect(countsAsMomentumProductive(name, "{}"), name).toBe(true);
    }
    expect(countsAsEfficiencyProgress("web_search", "{}")).toBe(false);
  });

  it("reads the call's arguments: a computation or a plain fetch is no file progress", () => {
    const compute = JSON.stringify({ code: "df['a'].sum()" });
    const save = JSON.stringify({ code: "df.to_csv('x')", output_file: "out/x.csv" });
    expect(countsAsEfficiencyProgress("run_analysis", compute)).toBe(false);
    expect(countsAsMomentumProductive("run_analysis", compute)).toBe(false);
    expect(countsAsEfficiencyProgress("run_analysis", save)).toBe(true);
    const plain = JSON.stringify({ url: "https://example.org/a" });
    const collect = JSON.stringify({ url: "https://example.org/a", mode: "collect" });
    expect(countsAsEfficiencyProgress("web_fetch", plain)).toBe(false);
    expect(countsAsEfficiencyProgress("web_fetch", collect)).toBe(true);
    const calls = [{ id: "a", function: { name: "run_analysis", arguments: compute } }];
    expect(batchMadeWorkspaceProgress(calls, [result("a", "42")])).toBe(false);
    expect(batchCountsAsMomentum(calls, [result("a", "42")])).toBe(false);
  });

  it("counts a workplan call as plan progress only when it changes the plan", () => {
    expect(countsAsEfficiencyProgress("workplan", JSON.stringify({ action: "status" }))).toBe(
      false
    );
    expect(countsAsEfficiencyProgress("workplan", "{}")).toBe(false);
    expect(
      countsAsEfficiencyProgress(
        "workplan",
        JSON.stringify({ action: "complete_step", step_id: "s1" })
      )
    ).toBe(true);
    expect(countsAsEfficiencyProgress("update_todo_list", "{}")).toBe(true);
  });
});
