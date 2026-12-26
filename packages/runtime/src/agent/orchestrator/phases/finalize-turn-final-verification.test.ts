import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { EvidenceLedger } from "../../evidence/evidence-ledger.js";
import { updateActiveEpochSliceState } from "../../workplan/tool.js";
import { runFinalVerificationTier } from "./finalize-turn-final-verification.js";
import type { CompletionGateOptions } from "./finalize-turn-qa-gate.js";

vi.mock("../../verification-router.js", () => ({
  buildOutstandingVerificationPlan: async () => ({ autoChecks: ["workspace_verify_project"] }),
  sliceRequiresBrowserVerification: () => false
}));
vi.mock("../../harness-auto-verify.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../harness-auto-verify.js")>()),
  runHarnessAutoVerification: async () => ({
    milestone: "final",
    allPassed: false,
    message: "",
    results: [
      {
        check: "workspace_verify_project",
        success: false,
        summary: "partial",
        findings: [],
        notChecked: [{ check: "test", reason: "pytest unavailable" }]
      }
    ]
  })
}));
vi.mock("./completion-verification.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./completion-verification.js")>()),
  requiresFinalVerificationTier: () => true
}));

describe("final verification that accepts parts it could not run", () => {
  it("names the slices left unverified beside the check that did not run", async () => {
    const root = await makeTempDir("mokun-final-unverified-");
    const scope = { workspaceRoot: root, sessionId: "" };
    const plan = {
      activeIndex: 1,
      slices: [
        { id: "a", title: "Import", allowedPatterns: ["*"], acceptanceChecks: [] },
        { id: "b", title: "Export", allowedPatterns: ["*"], acceptanceChecks: [] }
      ]
    };
    await updateActiveEpochSliceState(scope, plan, new Map([["a", true]]));
    let note = "";
    const loopCtx = {
      qaGateState: {},
      evidenceLedger: new EvidenceLedger(),
      workplanScope: scope,
      files: { filesModifiedThisSession: new Map() },
      plan: { slicePlanState: plan, setSlicePlan: () => undefined },
      steering: {
        openWorkAcceptedNote: "",
        holdOpenWorkNote: (text: string) => (note = text),
        markOpenWorkAccepted: () => undefined
      },
      output: { totalOutput: 0, lastSubstantialDeliverable: "", restore: () => undefined },
      verify: {
        filesChangedSinceLastAutoVerify: true,
        noteFinalAutoVerifyRan: () => undefined,
        recordFinalAutoVerify: () => undefined
      },
      taskHarness: {},
      resolveDoneGateEvidenceTier: async () => "major",
      qualitySessionDelta: () => undefined,
      flushEvidence: async () => undefined
    };
    const host = {
      workspaceRoot: root,
      registry: { all: () => [{ name: "workspace_verify_project" }] },
      history: { addSystemNoticeOnce: () => undefined },
      submitInput: {},
      transitionTurn: () => undefined,
      activeRunControls: new Map()
    };
    const options = {
      host,
      tctx: { loopCtx, modelProfile: { verification: "eager" } },
      assistantText: "Built.",
      discardCurrentAssistantTurn: () => undefined
    } as unknown as CompletionGateOptions;

    await expect(runFinalVerificationTier(options)).resolves.toBeNull();
    expect(note).toContain("[unverified] workspace_verify_project: Slice: Import");
    expect(note).toContain("[unverified] test: pytest unavailable");
  });
});
