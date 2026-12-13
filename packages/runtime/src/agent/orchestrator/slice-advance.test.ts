import { describe, expect, it } from "vitest";

import { EvidenceLedger } from "../evidence/evidence-ledger.js";
import { tryAdvanceSliceFromAutoVerify, tryAdvanceSliceFromEvidence } from "./slice-advance.js";
import { makeTempDir } from "@mokun/core/test-support";
import type { SlicePlanState } from "../slice-orchestrator.js";

function twoSlicePlan(): SlicePlanState {
  return {
    slices: [
      { id: "a", title: "A", allowedPatterns: ["*"], acceptanceChecks: [] },
      { id: "b", title: "B", allowedPatterns: ["*"], acceptanceChecks: [] }
    ],
    activeIndex: 0
  };
}

describe("tryAdvanceSliceFromAutoVerify", () => {
  it("does not treat a skipped AUTO VERIFY check as slice evidence", async () => {
    const state = twoSlicePlan();
    const result = await tryAdvanceSliceFromAutoVerify({
      slicePlanState: state,
      ledger: new EvidenceLedger(),
      workspaceRoot: "/tmp",
      workplanScope: { workspaceRoot: "/tmp", sessionId: "" },
      changedFiles: [],
      results: [{ check: "workspace_verify_project", success: true, skipped: true }]
    });
    expect(result.advanced).toBe(false);
    expect(result.systemMessage).toBeUndefined();
    expect(result.nextState).toBe(state);
  });
});

describe("tryAdvanceSliceFromEvidence steers", () => {
  it("hands the open acceptance checks over as data, not as a prose head", async () => {
    const root = await makeTempDir("mokun-slice-advance-");
    const state: SlicePlanState = {
      activeIndex: 0,
      slices: [
        {
          id: "a",
          title: "Core",
          allowedPatterns: ["*"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_verify_project", "workspace_quality_scan"]
        },
        { id: "b", title: "B", allowedPatterns: ["*"], acceptanceChecks: [] }
      ]
    };
    const result = await tryAdvanceSliceFromEvidence({
      slicePlanState: state,
      ledger: new EvidenceLedger(),
      workspaceRoot: root,
      workplanScope: { workspaceRoot: root, sessionId: "" },
      changedFiles: [],
      triggerToolName: "workspace_verify_project",
      triggerContent: JSON.stringify({ success: true })
    });
    expect(result.advanced).toBe(false);
    expect(result.systemMessage).toBeUndefined();
    expect(result.control?.key).toBe("slice-acceptance");
    expect(result.control?.state.family).toBe("verification_follow_up");
    expect(result.control?.state.summary).toContain("Core");
    expect(result.control?.state.evidenceScope).toContain("workspace_quality_scan");
  });
});
