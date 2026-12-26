import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { EvidenceLedger } from "../../evidence/evidence-ledger.js";
import { recordVerificationEvidence } from "../../evidence/verification-evidence.js";
import type { SlicePlanState } from "../../workplan/slice-orchestrator.js";
import { updateActiveEpochSliceState } from "../../workplan/tool.js";
import { runStructuralYieldGate } from "./finalize-turn-open-work.js";
import type { CompletionGateOptions } from "./finalize-turn-qa-gate.js";

const UNRUN_TESTS = JSON.stringify({
  success: false,
  partial: true,
  unrun_tests_only: true,
  summary: "Project verification partial — no test ran."
});

const PLAN: SlicePlanState = {
  activeIndex: 1,
  slices: [
    { id: "a", title: "Import", allowedPatterns: ["*"], acceptanceChecks: [] },
    {
      id: "b",
      title: "Export",
      allowedPatterns: ["*"],
      acceptanceChecks: [],
      requiredHarnessChecks: ["workspace_verify_project"]
    }
  ]
};

/** The gate over a finished plan whose slices carry `marked`, after `verdict`. */
async function runGate(marked: string[], verdict: string) {
  const root = await makeTempDir("mokun-open-work-");
  const scope = { workspaceRoot: root, sessionId: "" };
  await updateActiveEpochSliceState(scope, PLAN, new Map(marked.map((id) => [id, true])));
  const ledger = new EvidenceLedger();
  await recordVerificationEvidence({
    ledger,
    workspaceRoot: root,
    subjects: [],
    results: [{ name: "workspace_verify_project", content: verdict }]
  });
  const notices: string[] = [];
  const nudge = vi.fn(() => ({ allowed: false, attempt: 1 }));
  const host = {
    owner: {},
    responseMode: "code",
    workspaceRoot: root,
    registry: { all: () => [{ name: "workspace_verify_project" }] },
    history: {
      hasSystemNotice: (text: string) => notices.includes(text),
      addSystemNoticeOnce: (text: string) => notices.push(text)
    },
    transitionTurn: () => undefined,
    recordOutcomeAwareQaNudge: nudge
  };
  const loopCtx = {
    shouldEnforceFinalQaGate: () => true,
    steering: {
      openWorkAccepted: false,
      holdOpenWorkNote: () => undefined,
      markOpenWorkAccepted: () => undefined
    },
    files: { filesModifiedThisSession: new Map() },
    evidenceLedger: ledger,
    workplanScope: scope,
    plan: { slicePlanState: PLAN },
    output: { totalOutput: 0, lastSubstantialDeliverable: "", restore: () => undefined },
    taskHarness: { actClass: "until_done" },
    activeRecoveryMode: null
  };
  const options = {
    host,
    tctx: { loopCtx },
    assistantText: "Both slices are built.",
    discardCurrentAssistantTurn: () => undefined
  } as unknown as CompletionGateOptions;
  return { options, notices, nudge };
}

// A final tier still to run holds the answer: the turn's completion stays out of these tests.
vi.mock("./completion-verification.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./completion-verification.js")>()),
  requiresFinalVerificationTier: () => true
}));

describe("open work with a slice whose tests cannot run", () => {
  it("lists a marked last slice as unverified without asking for another turn", async () => {
    const { options, notices, nudge } = await runGate(["b"], UNRUN_TESTS);
    const result = await runStructuralYieldGate(options, false);

    expect(result).toMatchObject({ kind: "yield_passed" });
    expect(nudge).not.toHaveBeenCalled();
    expect(notices.join("\n")).toContain("[unverified] workspace_verify_project: Slice: Export");
    expect(notices.join("\n")).not.toContain("Active slice incomplete");
  });

  it("keeps an unmarked last slice as unfinished work", async () => {
    const { options, notices, nudge } = await runGate(["a"], UNRUN_TESTS);
    await runStructuralYieldGate(options, false);

    expect(nudge).toHaveBeenCalled();
    expect(notices.join("\n")).toContain("Active slice incomplete");
    expect(notices.join("\n")).toContain("Slice: Import");
  });

  it("asks again for a marked last slice once a later check failed", async () => {
    const failed = JSON.stringify({ success: false, failed_checks: ["eslint"] });
    const { options, nudge } = await runGate(["b"], failed);
    await runStructuralYieldGate(options, false);

    expect(nudge).toHaveBeenCalled();
  });
});
