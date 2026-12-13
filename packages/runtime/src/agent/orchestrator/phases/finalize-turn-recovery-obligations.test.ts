import { describe, expect, it } from "vitest";
import { createQaGateState } from "../../qa-gate.js";
import {
  collectRecoveryObligationBlockers,
  noteModelFactCheckRecords
} from "./finalize-turn-recovery-obligations.js";

describe("collectRecoveryObligationBlockers", () => {
  it("names an unresolved blocked write", () => {
    const state = createQaGateState();
    state.anchorRecoveryRequired = true;
    state.anchorRecoveryPath = "src/app.ts";
    expect(
      collectRecoveryObligationBlockers(state, 0).some(
        (line) => line.includes("[WRITE RECOVERY]") && line.includes("src/app.ts")
      )
    ).toBe(true);
  });

  it("drops the write blocker once the recovery is complete", () => {
    const state = createQaGateState();
    state.anchorRecoveryRequired = false;
    expect(collectRecoveryObligationBlockers(state, 0)).toEqual([]);
  });

  it("names an open skill build recovery", () => {
    const state = createQaGateState();
    state.skillBuildRecoveryOpen = true;
    state.skillBuildRecoverySummary = "[SKILL BUILD RECOVERY] blocking issue";
    expect(
      collectRecoveryObligationBlockers(state, 0).some((line) =>
        line.includes("[SKILL BUILD RECOVERY]")
      )
    ).toBe(true);
  });

  it("holds a red browser verify while the tree is unchanged", () => {
    const state = createQaGateState();
    noteModelFactCheckRecords(
      state,
      [{ checkId: "workspace_browser_verify", outcome: "fail", summary: "#total is null" }],
      4
    );
    const blockers = collectRecoveryObligationBlockers(state, 4);
    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain("[FAILED CHECK]");
    expect(blockers[0]).toContain("#total is null");
  });

  it("drops the red check once something was written after it", () => {
    const state = createQaGateState();
    noteModelFactCheckRecords(
      state,
      [{ checkId: "workspace_browser_verify", outcome: "fail", summary: "#total is null" }],
      4
    );
    expect(collectRecoveryObligationBlockers(state, 5)).toEqual([]);
  });

  it("clears the red check when a later run passes or is waived", () => {
    for (const outcome of ["pass", "skip", "partial"] as const) {
      const state = createQaGateState();
      noteModelFactCheckRecords(
        state,
        [
          { checkId: "workspace_browser_verify", outcome: "fail", summary: "red" },
          { checkId: "workspace_browser_verify", outcome, summary: "later" }
        ],
        2
      );
      expect(collectRecoveryObligationBlockers(state, 2)).toEqual([]);
    }
  });

  it("leaves heuristic scans and unreadable results out", () => {
    const state = createQaGateState();
    noteModelFactCheckRecords(
      state,
      [
        { checkId: "workspace_quality_scan", outcome: "fail", summary: "god file" },
        { checkId: "workspace_perf_scan", outcome: "fail", summary: "slow" }
      ],
      1
    );
    expect(collectRecoveryObligationBlockers(state, 1)).toEqual([]);
    noteModelFactCheckRecords(
      state,
      [
        { checkId: "workspace_verify_project", outcome: "fail", summary: "tsc: 2 errors" },
        { checkId: "workspace_verify_project", outcome: "unknown", summary: "unreadable" }
      ],
      1
    );
    expect(collectRecoveryObligationBlockers(state, 1)[0]).toContain("tsc: 2 errors");
  });
});
