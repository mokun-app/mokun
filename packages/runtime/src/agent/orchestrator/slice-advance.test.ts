import { describe, expect, it } from "vitest";

import { EvidenceLedger } from "../evidence/evidence-ledger.js";
import { recordVerificationEvidence } from "../evidence/verification-evidence.js";
import { buildCheckResult } from "../auto-verify-result.js";
import { sliceStateFromEpoch } from "../workplan/slice-view.js";
import { formatWorkplanPrompt, workplanStepProgress } from "../workplan/render.js";
import { activeWorkplanEpoch, loadWorkplan } from "../workplan/store.js";
import { updateActiveEpochSliceState } from "../workplan/tool.js";
import { tryAdvanceSliceFromAutoVerify, tryAdvanceSliceFromEvidence } from "./slice-advance.js";
import { advanceSliceFromToolEvidence } from "./tool-call/tool-call-post-effects-workplan.js";
import type { PostEffectContext } from "./tool-call/tool-call-post-effects-context.js";
import { makeTempDir } from "@mokun/core/test-support";
import type { SlicePlanState } from "../workplan/slice-orchestrator.js";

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

/** A verify verdict whose only gap is a test run the machine cannot do. */
const UNRUN_TESTS = JSON.stringify({
  success: false,
  partial: true,
  unrun_tests_only: true,
  summary: "Project verification partial — no test ran (pytest unavailable).",
  failed_checks: [],
  checks: [{ check: "test", success: true, skipped: true, skipReason: "pytest unavailable" }]
});
const FAILED_LINT = JSON.stringify({
  success: false,
  partial: true,
  summary: "Project verification failed: eslint.",
  failed_checks: ["eslint"]
});
const PASSED = JSON.stringify({ success: true, partial: false, summary: "passed" });

describe("a slice whose tests cannot run here", () => {
  async function setup(state: SlicePlanState = twoSlicePlan()) {
    const root = await makeTempDir("mokun-slice-unverified-");
    const scope = { workspaceRoot: root, sessionId: "" };
    await updateActiveEpochSliceState(scope, state);
    const ledger = new EvidenceLedger();
    const verify = async (content: string, plan: SlicePlanState) => {
      await recordVerificationEvidence({
        ledger,
        workspaceRoot: root,
        subjects: [],
        results: [{ name: "workspace_verify_project", content }]
      });
      return tryAdvanceSliceFromEvidence({
        slicePlanState: plan,
        ledger,
        workspaceRoot: root,
        workplanScope: scope,
        changedFiles: [],
        triggerToolName: "workspace_verify_project",
        triggerContent: content
      });
    };
    const epoch = async () => activeWorkplanEpoch((await loadWorkplan(scope))!)!;
    const marked = async () => (await epoch()).steps.filter((s) => s.unverified).map((s) => s.id);
    return { root, scope, ledger, verify, epoch, marked, state };
  }

  it("advances, stores the mark and tells the model", async () => {
    const { verify, epoch, marked, state, ledger } = await setup();
    const result = await verify(UNRUN_TESTS, state);

    expect(result.advanced).toBe(true);
    expect(result.control?.key).toBe("slice-unverified");
    expect(result.systemMessage).toContain("unverified");
    expect(await marked()).toEqual(["a"]);
    expect(formatWorkplanPrompt(await epoch())).toContain("not verified");
    expect(workplanStepProgress(await epoch())[0]).toMatchObject({ unverified: true });
    expect(sliceStateFromEpoch(await epoch())?.activeIndex).toBe(1);
    expect(
      ledger.hasFreshPass({
        checkIds: ["workspace_verify_project"],
        subject: [],
        identity: ledger.all()[0]!.identity
      })
    ).toBe(false);
  });

  it("advances from the tool call although the verdict reads as a failed call", async () => {
    const { root, scope, ledger, state } = await setup();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: [],
      results: [{ name: "workspace_verify_project", content: UNRUN_TESTS }]
    });
    let plan = state;
    const controls: string[] = [];
    await advanceSliceFromToolEvidence({
      regularCalls: [{ function: { name: "workspace_verify_project" } }],
      results: [{ content: UNRUN_TESTS }],
      workspaceRoot: root,
      history: { addSystemNoticeOnce: () => undefined },
      sink: { addStructuredControl: (key: string) => controls.push(key) },
      loopCtx: {
        evidenceLedger: ledger,
        workplanScope: scope,
        files: { filesModifiedThisSession: new Map() },
        plan: {
          get slicePlanState() {
            return plan;
          },
          setSlicePlan: (next: SlicePlanState) => {
            plan = next;
          }
        }
      }
    } as unknown as PostEffectContext);

    expect(plan.activeIndex).toBe(1);
    expect(controls).toEqual(["slice-unverified"]);
  });

  it("stays put when a check failed", async () => {
    const { verify, marked, state } = await setup();
    await verify(UNRUN_TESTS.replace('"unrun_tests_only":true,', ""), state);
    const result = await verify(FAILED_LINT, state);

    expect(result.advanced).toBe(false);
    expect(await marked()).toEqual([]);
  });

  it("marks the last slice in place and a later real pass clears every mark", async () => {
    const { verify, marked, state } = await setup();
    const first = await verify(UNRUN_TESTS, state);
    const last = await verify(UNRUN_TESTS, first.nextState);
    expect(last.advanced).toBe(false);
    expect(await marked()).toEqual(["a", "b"]);

    await verify(PASSED, first.nextState);
    expect(await marked()).toEqual([]);
  });

  it("moves on from the final report while the report still says not checked", async () => {
    const { root, scope, ledger, state, marked } = await setup();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: [],
      results: [{ name: "workspace_verify_project", content: UNRUN_TESTS }]
    });
    const report = buildCheckResult("workspace_verify_project", UNRUN_TESTS);
    expect(report.notChecked).toEqual([{ check: "test", reason: "pytest unavailable" }]);

    const result = await tryAdvanceSliceFromAutoVerify({
      slicePlanState: state,
      ledger,
      workspaceRoot: root,
      workplanScope: scope,
      changedFiles: [],
      results: [report]
    });
    expect(result.advanced).toBe(true);
    expect(await marked()).toEqual(["a"]);
  });
});
