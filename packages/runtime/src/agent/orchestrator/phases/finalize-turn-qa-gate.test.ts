import { describe, expect, it, vi } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { LoopSubmitFacts } from "../loop-turn/loop-turn-submit-facts.js";
import { defaultTaskHarnessContext } from "../../greenfield-task-detection.js";
import type { FinalizePhaseHost } from "./phase-hosts.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { runCompletionGates } from "./finalize-turn-qa-gate.js";
import { recordVerificationEvidence } from "../../evidence/verification-evidence.js";
import { runHarnessAutoVerification } from "../../harness-auto-verify.js";
import { buildOutstandingVerificationPlan } from "../../verification-router.js";
import { buildVerificationBlockedRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import { buildExploreRecoveryMode } from "../../policy/recovery/recovery-mode-builders.js";
import { makeTempDir } from "@mokun/core/test-support";
import { RunHandleState } from "../host-run-state.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { hostStub } from "../host-stub-test-support.js";

function submitInputOf(traceSubmitId: string): SubmitInputState {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace(traceSubmitId, undefined);
  return submitInput;
}

function runHandles(loopCtx: LoopTurnContext, canary: string): RunHandleState {
  const run = new RunHandleState();
  run.beginControls(canary);
  run.attachLoopCtx(loopCtx);
  return run;
}

vi.mock("../../harness-auto-verify.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../harness-auto-verify.js")>();
  return {
    ...actual,
    runHarnessAutoVerification: vi.fn()
  };
});

vi.mock("../../verification-router.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../verification-router.js")>();
  return {
    ...actual,
    buildOutstandingVerificationPlan: vi.fn()
  };
});

/** Realistic `recordOutcomeAwareQaNudge` result — branded retries require a finite limit. */
function qaNudgeEvent(allowed: boolean, attempt: number) {
  return {
    kind: "verify_nudge" as const,
    subject: "test",
    causeCode: "verification_incomplete",
    budgetKey: "qa_global:test",
    cause: "test",
    remedy: "test",
    scope: "submit" as const,
    scopeId: "test-submit",
    attempt,
    allowed,
    limit: 2
  };
}

function makeContext(
  workspaceRoot: string = process.cwd(),
  facts: Partial<LoopSubmitFacts> = {}
): {
  host: OrchestratorHost & FinalizePhaseHost;
  tctx: TurnContext;
} {
  const loopCtx = new LoopTurnContext({
    responseMode: "chat",
    runGoal: "investigate",
    userMessage: "Summarize what changed",
    ...facts
  });
  const host = hostStub<OrchestratorHost & FinalizePhaseHost>({
    owner: {},
    responseMode: "chat",
    finalQaGateMode: "off",
    unresolvedPartialDeliverables: new Map(),
    activeRunControls: new Map(),
    run: runHandles(loopCtx, "test-canary"),
    policyEngine: { getSteering: () => "verbose" },
    workspaceRoot,
    submitInput: submitInputOf("test-submit"),
    recordOutcomeAwareQaNudge: vi.fn(() => qaNudgeEvent(true, 1))
  });
  const tctx = {
    loopCtx,
    role: "main",
    modelProfile: {}
  } as unknown as TurnContext;
  return { host, tctx };
}

describe("runCompletionGates recovery obligations (fact-based, both modes)", () => {
  it("defers Done on an open write recovery in chat, then fails open when the budget is spent", async () => {
    const { host, tctx } = makeContext();
    (host as unknown as { finalQaGateMode: string }).finalQaGateMode = "proportional";
    tctx.loopCtx.qaGateState.anchorRecoveryRequired = true;
    tctx.loopCtx.qaGateState.anchorRecoveryPath = "artifacts/demo/index.html";
    const discard = vi.fn();

    const deferred = await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: discard,
      assistantText: "Done."
    });
    expect(deferred).toEqual({ kind: "retry_turn" });
    expect(discard).toHaveBeenCalledWith("recovery_obligation_open");

    (host.recordOutcomeAwareQaNudge as ReturnType<typeof vi.fn>).mockReturnValue(
      qaNudgeEvent(false, 3)
    );
    const delivered = await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "Done."
    });
    expect(delivered.kind).toBe("gates_passed");
  });

  it("stays out of the way when QA gating is off or nothing is open", async () => {
    const { host, tctx } = makeContext();
    tctx.loopCtx.qaGateState.skillBuildRecoveryOpen = true;
    const off = await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "Done."
    });
    expect(off.kind).toBe("gates_passed");

    (host as unknown as { finalQaGateMode: string }).finalQaGateMode = "proportional";
    tctx.loopCtx.qaGateState.skillBuildRecoveryOpen = false;
    const clean = await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "Done."
    });
    expect(clean.kind).toBe("gates_passed");
  });
});

describe("runCompletionGates with a plan awaiting approval", () => {
  const TODOS = [{ id: "1", status: "pending" as const, content: "Add the tide table" }];

  async function answerIn(mode: "plan" | "accept-edits", changed: string[] = []) {
    const { host, tctx } = makeContext(await makeTempDir("mokun-plan-gate-"), {
      responseMode: "code",
      userMessage: "plan the tide table"
    });
    const slice = (id: string) => ({ id, title: id, allowedPatterns: ["*"], acceptanceChecks: [] });
    tctx.loopCtx.plan.setSlicePlan({ activeIndex: 0, slices: [slice("table"), slice("export")] });
    for (const file of changed) {
      tctx.loopCtx.files.filesModifiedThisSession.set(file, "workspace_create");
    }
    Object.assign(host, {
      owner: { getApprovalMode: () => mode, getTodos: () => TODOS },
      responseMode: "code",
      finalQaGateMode: "proportional",
      registry: { all: () => [] },
      transitionTurn: vi.fn(),
      history: { addMessage: vi.fn(), addSystemNoticeOnce: vi.fn(), hasSystemNotice: () => false }
    });
    const discard = vi.fn();
    const result = await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: discard,
      assistantText: "1. Add the tide table."
    });
    return { result, discard };
  }

  it("keeps the plan: its open steps are the proposal, not unfinished work", async () => {
    const { result, discard } = await answerIn("plan");
    expect(result).toMatchObject({
      kind: "gates_passed",
      evidence: { tier: "opt_out", reason: "plan_awaits_approval" }
    });
    expect(discard).not.toHaveBeenCalled();
  });

  it.each([
    ["another mode", "accept-edits", []],
    ["a run that already changed files", "plan", ["src/tides.ts"]]
  ] as const)("still holds open steps in %s", async (_case, mode, changed) => {
    const { discard } = await answerIn(mode, [...changed]);
    expect(discard).toHaveBeenCalled();
  });
});

describe("runCompletionGates QA exhaustion", () => {
  it("returns a blocked completion outcome when a fact check stays red", async () => {
    const { host, tctx } = makeContext(await makeTempDir("mokun-qa-stop-"), {
      responseMode: "code",
      userMessage: "build the app"
    });
    const loopCtx = tctx.loopCtx;
    loopCtx.files.filesModifiedThisSession.set("src/app.ts", "workspace_create");
    loopCtx.scaffold.seed({
      stackBootstrapped: false,
      scaffoldEstablished: false,
      greenfieldMode: true
    });
    loopCtx.qaGateState.anchorRecoveryRequired = true;

    Object.assign(host, {
      responseMode: "code",
      finalQaGateMode: "proportional",
      id: "qa-stop-test",
      registry: { all: () => [] },
      transitionTurn: vi.fn(),
      emitTurnEndedToClient: vi.fn(),
      history: { addMessage: vi.fn(), addSystemNoticeOnce: vi.fn(), hasSystemNotice: () => false },
      recordRecovery: vi.fn(),
      recordOutcomeAwareQaNudge: vi.fn(() => qaNudgeEvent(false, 3))
    });
    Object.assign(tctx, { modelProfile: { verification: "eager" } });
    vi.mocked(buildOutstandingVerificationPlan).mockResolvedValue({
      autoChecks: []
    });
    vi.mocked(runHarnessAutoVerification).mockResolvedValue({
      milestone: "final",
      results: [
        {
          check: "workspace_verify_project",
          success: false,
          summary: "typecheck failed",
          findings: [{ message: "type error" }]
        }
      ],
      allPassed: false,
      message: "typecheck failed"
    });

    const result = await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "I implemented the app."
    });

    expect(result.kind).toBe("complete");
    expect(tctx.runBlocked).toBe(true);
    expect(host.transitionTurn).toHaveBeenCalledWith("blocked", "qa_exhausted_status");
    const finalText = vi.mocked(host.emitTurnEndedToClient).mock.calls[0]?.[0] ?? "";
    expect(finalText).toContain("typecheck failed");
    // Attempt 3: the earlier reports stayed visible; the status does not quote another copy.
    expect(finalText).not.toContain("What the model answered, not verified");
    expect(finalText).not.toContain("I implemented the app.");
  });

  describe("partial deliverable with the retry budget spent", () => {
    function fidelityStop(takenBack: boolean): string {
      const { host, tctx } = makeContext();
      Object.assign(host, {
        id: "fidelity-stop-test",
        unresolvedPartialDeliverables: new Map([
          [
            "report.docx",
            {
              fidelity: {
                dropped: [{ what: "table 2", why: "no rows", remedy: "pass the rows as records" }]
              }
            }
          ]
        ]),
        transitionTurn: vi.fn(),
        emitTurnEndedToClient: vi.fn(),
        history: { addMessage: vi.fn() },
        recordRecovery: vi.fn(() => ({ ...qaNudgeEvent(false, 3), kind: "fidelity_nudge" }))
      });
      void runCompletionGates({
        host,
        tctx,
        discardCurrentAssistantTurn: vi.fn(() => takenBack),
        assistantText: "The report is attached with both tables."
      });
      expect(host.emitTurnEndedToClient).toHaveBeenCalledTimes(1);
      return vi.mocked(host.emitTurnEndedToClient).mock.calls[0]?.[0] ?? "";
    }

    it("carries the draft under the status when the discard took it back", () => {
      const stop = fidelityStop(true);
      expect(stop).toContain("table 2: no rows");
      expect(stop).toContain("The report is attached with both tables.");
    });

    it("does not quote the draft a second time when the discard kept it visible", () => {
      const stop = fidelityStop(false);
      expect(stop).toContain("table 2: no rows");
      expect(stop).not.toContain("The report is attached with both tables.");
    });
  });

  it("reports heuristic auto-verify failures without holding Done", async () => {
    const { host, tctx } = makeContext(await makeTempDir("mokun-qa-heuristic-"), {
      responseMode: "code",
      userMessage: "build the app"
    });
    const loopCtx = tctx.loopCtx;
    loopCtx.files.filesModifiedThisSession.set("src/app.ts", "workspace_create");
    loopCtx.scaffold.seed({
      stackBootstrapped: false,
      scaffoldEstablished: false,
      greenfieldMode: true
    });
    expect(loopCtx.resolveDoneGateEvidenceTierSync()).toBe("major");
    const discard = vi.fn();
    Object.assign(host, {
      responseMode: "code",
      finalQaGateMode: "proportional",
      id: "qa-heuristic-test",
      registry: { all: () => [] },
      transitionTurn: vi.fn(),
      emitTurnEndedToClient: vi.fn(),
      owner: { getTodos: () => [] },
      history: { addMessage: vi.fn(), addSystemNoticeOnce: vi.fn(), hasSystemNotice: () => false },
      recordRecovery: vi.fn(),
      recordOutcomeAwareQaNudge: vi.fn(() => qaNudgeEvent(true, 1))
    });
    Object.assign(tctx, { modelProfile: { verification: "eager" } });
    vi.mocked(buildOutstandingVerificationPlan).mockResolvedValue({ autoChecks: [] });
    vi.mocked(runHarnessAutoVerification).mockResolvedValue({
      milestone: "final",
      results: [
        {
          check: "behavioral_verify",
          success: false,
          summary: "button click had no visible effect",
          findings: [{ message: "no DOM change" }]
        },
        {
          check: "workspace_quality_scan",
          success: false,
          summary: "long function",
          findings: [{ message: "god function" }]
        }
      ],
      allPassed: false,
      message: "behavioral_verify failed"
    });

    const result = await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: discard,
      assistantText: "I implemented the app."
    });

    expect(result.kind).toBe("gates_passed");
    expect(discard).not.toHaveBeenCalled();
    expect(host.recordOutcomeAwareQaNudge).not.toHaveBeenCalled();
    expect(host.emitTurnEndedToClient).not.toHaveBeenCalled();
    expect(tctx.runBlocked).toBeFalsy();
    expect(loopCtx.verify.lastFinalAutoVerifyPassed).toBe(true);
    expect(host.activeRunControls.has("auto-verify")).toBe(false);
  });

  it("does not emit an accepted-with-note answer before final verification settles", async () => {
    const { host, tctx } = makeContext(await makeTempDir("mokun-qa-defer-"), {
      responseMode: "code",
      taskHarness: { ...defaultTaskHarnessContext(), actClass: "ask" },
      userMessage: "How is the app coming along?"
    });
    const loopCtx = tctx.loopCtx;
    loopCtx.files.filesModifiedThisSession.set("src/app.ts", "workspace_create");
    loopCtx.scaffold.seed({
      stackBootstrapped: false,
      scaffoldEstablished: false,
      greenfieldMode: true
    });
    expect(loopCtx.armRecoveryMode(buildExploreRecoveryMode(5)).outcome).toBe("armed");
    expect(loopCtx.resolveDoneGateEvidenceTierSync()).toBe("major");
    Object.assign(host, {
      responseMode: "code",
      finalQaGateMode: "proportional",
      id: "qa-deferred-answer-test",
      registry: { all: () => [] },
      transitionTurn: vi.fn(),
      emitTurnEndedToClient: vi.fn(),
      owner: { getTodos: () => [{ status: "pending", content: "Finish the docs" }] },
      history: { addMessage: vi.fn(), addSystemNoticeOnce: vi.fn(), hasSystemNotice: () => false },
      recordRecovery: vi.fn(),
      recordOutcomeAwareQaNudge: vi.fn(() => qaNudgeEvent(false, 3))
    });
    Object.assign(tctx, { modelProfile: { verification: "eager" } });
    vi.mocked(buildOutstandingVerificationPlan).mockResolvedValue({
      autoChecks: []
    });
    vi.mocked(runHarnessAutoVerification).mockResolvedValue({
      milestone: "final",
      results: [
        {
          check: "workspace_verify_project",
          success: false,
          summary: "typecheck failed",
          findings: [{ message: "type error" }]
        }
      ],
      allPassed: false,
      message: "typecheck failed"
    });

    const result = await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "The app is ready."
    });

    expect(result.kind).toBe("complete");
    expect(host.emitTurnEndedToClient).toHaveBeenCalledTimes(1);
    const finalText = vi.mocked(host.emitTurnEndedToClient).mock.calls[0]?.[0] ?? "";
    expect(finalText).not.toContain("Still open after this answer");
    expect(finalText).toContain("typecheck failed");
    expect(finalText).not.toContain("The app is ready.");
  });
});

describe("runCompletionGates open work after the one reminder", () => {
  async function runOpenWork(args: {
    actClass: "until_done" | "ask";
    reminderAllowed: boolean;
    steer?: boolean;
    addSystemNoticeOnce?: ReturnType<typeof vi.fn>;
    hasSystemNotice?: ReturnType<typeof vi.fn>;
  }) {
    const { host, tctx } = makeContext(await makeTempDir("mokun-open-work-note-"), {
      responseMode: "code",
      taskHarness: {
        ...defaultTaskHarnessContext(),
        servingClass: args.steer ? "local_fragile" : "hosted",
        actClass: args.actClass
      },
      userMessage: "finish the arena"
    });
    const loopCtx = tctx.loopCtx;
    loopCtx.files.filesModifiedThisSession.set("src/app.ts", "workspace_replace");
    if (args.steer)
      expect(loopCtx.armRecoveryMode(buildExploreRecoveryMode(5)).outcome).toBe("armed");
    const discard = vi.fn();
    const history = {
      addMessage: vi.fn(),
      addSystemNoticeOnce: args.addSystemNoticeOnce ?? vi.fn(() => true),
      hasSystemNotice: args.hasSystemNotice ?? vi.fn(() => false)
    };
    Object.assign(host, {
      responseMode: "code",
      finalQaGateMode: "proportional",
      id: "open-work-note-test",
      registry: { all: () => [] },
      turnState: { isTerminal: () => false },
      transitionTurn: vi.fn(),
      emitTurnEndedToClient: vi.fn(),
      owner: { getTodos: () => [{ id: "1", status: "pending", content: "Add health pickups" }] },
      history,
      recordRecovery: vi.fn(),
      recordOutcomeAwareQaNudge: vi.fn(() => qaNudgeEvent(args.reminderAllowed, 2))
    });
    const result = await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: discard,
      assistantText: "Built the arena and the HUD."
    });
    return { host, tctx, loopCtx, result, discard, history };
  }

  it("delivers the answer with the residual note and reports the spent budget, not a steer", async () => {
    const { host, tctx, loopCtx, result, discard, history } = await runOpenWork({
      actClass: "until_done",
      reminderAllowed: false
    });

    expect(result.kind).toBe("complete");
    expect(tctx.runBlocked).toBeFalsy();
    expect(discard).toHaveBeenCalledWith(undefined, { recommitted: true });
    expect(host.transitionTurn).not.toHaveBeenCalledWith("blocked", expect.anything());
    expect(host.transitionTurn).toHaveBeenCalledWith(
      "completing",
      "open_work_accepted_budget_spent"
    );
    const finalText = vi.mocked(host.emitTurnEndedToClient).mock.calls[0]?.[0] ?? "";
    expect(finalText).toContain("Built the arena and the HUD.");
    expect(finalText).toContain("Still open after this answer");
    expect(finalText).toContain("Add health pickups");
    expect(loopCtx.steering.openWorkAccepted).toBe(true);
    expect(history.addMessage).not.toHaveBeenCalled();
    expect(history.addSystemNoticeOnce).toHaveBeenCalledTimes(1);
  });

  it("reports a steer when an ask turn's steer authorized Done", async () => {
    const { host, result } = await runOpenWork({
      actClass: "ask",
      reminderAllowed: true,
      steer: true
    });

    expect(result.kind).toBe("complete");
    expect(host.transitionTurn).toHaveBeenCalledWith("completing", "open_work_accepted_by_steer");
  });

  it("does not repeat the reminder or the list once the user got this exact open work", async () => {
    const seen = new Set<string>();
    const addSystemNoticeOnce = vi.fn((content: string) => {
      if (seen.has(content)) return false;
      seen.add(content);
      return true;
    });
    const hasSystemNotice = vi.fn((content: string) => seen.has(content));
    const first = await runOpenWork({
      actClass: "until_done",
      reminderAllowed: false,
      addSystemNoticeOnce,
      hasSystemNotice
    });
    const second = await runOpenWork({
      actClass: "until_done",
      reminderAllowed: true,
      addSystemNoticeOnce,
      hasSystemNotice
    });

    expect(first.host.recordOutcomeAwareQaNudge).toHaveBeenCalledTimes(1);
    expect(second.host.recordOutcomeAwareQaNudge).not.toHaveBeenCalled();
    expect(second.discard).not.toHaveBeenCalled();
    expect(second.result.kind).toBe("gates_passed");
    expect(second.host.emitTurnEndedToClient).not.toHaveBeenCalled();
    expect(addSystemNoticeOnce).toHaveBeenCalledTimes(1);
    expect(seen.size).toBe(1);
  });
});

describe("runCompletionGates structural plan projection", () => {
  it.each(["local_fragile", "hosted"] as const)(
    "requests bookkeeping-only reconciliation for a stale evidenced plan (%s)",
    async (servingClass) => {
      const workspaceRoot = await makeTempDir("mokun-stale-plan-");
      await writeFile(path.join(workspaceRoot, "index.html"), "<html>complete</html>", "utf8");
      const { host, tctx } = makeContext(workspaceRoot, {
        responseMode: "code",
        taskHarness: {
          ...defaultTaskHarnessContext(),
          servingClass,
          actClass: "greenfield_build"
        }
      });
      const loopCtx = tctx.loopCtx;
      loopCtx.files.filesModifiedThisSession.set("index.html", "workspace_create");
      loopCtx.plan.setSlicePlan({
        activeIndex: 0,
        slices: ["foundation", "interaction", "polish"].map((id) => ({
          id,
          title: id,
          allowedPatterns: ["index.html"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_browser_verify"]
        }))
      });
      await recordVerificationEvidence({
        ledger: loopCtx.evidenceLedger,
        workspaceRoot,
        subjects: ["index.html"],
        results: [
          {
            name: "workspace_browser_verify",
            content: JSON.stringify({ success: true, behavioral_complete: true })
          }
        ]
      });
      Object.assign(host, {
        responseMode: "code",
        finalQaGateMode: "off",
        registry: { all: () => [{ name: "workspace_browser_verify" }] },
        owner: { getTodos: () => [] },
        transitionTurn: vi.fn(),
        history: {
          addMessage: vi.fn(),
          addSystemNoticeOnce: vi.fn(),
          hasSystemNotice: () => false
        },
        recordOutcomeAwareQaNudge: vi.fn(() => qaNudgeEvent(true, 1))
      });

      const result = await runCompletionGates({
        host,
        tctx,
        discardCurrentAssistantTurn: vi.fn(),
        assistantText: "The app is complete."
      });

      expect(result).toEqual({ kind: "retry_turn" });
      expect(loopCtx.plan.slicePlanState?.activeIndex).toBe(0);
      expect(host.recordOutcomeAwareQaNudge).toHaveBeenCalledTimes(1);
      expect(loopCtx.activeRecoveryMode).toMatchObject({
        kind: "open_work",
        allowedToolFamilies: ["task tracking", "workspace write"],
        suggestedTools: ["workplan"]
      });
      expect(loopCtx.activeRecoveryMode?.exitCondition).toContain(
        "truthfully reconciled/replanned"
      );
    }
  );
});

describe("runCompletionGates final verification ownership", () => {
  it("a passing final verify does not clear a verification_blocked mode it does not own", async () => {
    const { host, tctx } = makeContext(await makeTempDir("mokun-qa-owner-"), {
      responseMode: "code",
      userMessage: "build the app"
    });
    const loopCtx = tctx.loopCtx;
    loopCtx.files.filesModifiedThisSession.set("src/app.ts", "workspace_create");
    loopCtx.verify.recordFinalAutoVerify(true);
    expect(
      loopCtx.armRecoveryMode(
        buildVerificationBlockedRecoveryMode(
          "Completion is blocked until verification evidence is satisfied."
        )
      ).outcome
    ).toBe("armed");
    Object.assign(host, {
      responseMode: "code",
      finalQaGateMode: "proportional",
      id: "qa-owner-test",
      registry: { all: () => [] },
      transitionTurn: vi.fn(),
      emitTurnEndedToClient: vi.fn(),
      history: { addMessage: vi.fn(), addSystemNoticeOnce: vi.fn(), hasSystemNotice: () => false },
      recordRecovery: vi.fn(),
      recordOutcomeAwareQaNudge: vi.fn(() => qaNudgeEvent(true, 1))
    });
    vi.mocked(buildOutstandingVerificationPlan).mockResolvedValue({
      autoChecks: ["workspace_verify_project"]
    });
    vi.mocked(runHarnessAutoVerification).mockResolvedValue({
      milestone: "final",
      results: [
        { check: "workspace_verify_project", success: true, summary: "passed", findings: [] }
      ],
      allPassed: true,
      message: "passed"
    });

    await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "The app is ready."
    });

    expect(loopCtx.activeRecoveryMode?.kind).toBe("verification_blocked");
  });

  it("traces each final auto-verify check like the mid-run tiers do", async () => {
    const { host, tctx } = makeContext(await makeTempDir("mokun-qa-trace-"), {
      responseMode: "code",
      userMessage: "build the app"
    });
    tctx.loopCtx.files.filesModifiedThisSession.set("src/app.ts", "workspace_create");
    tctx.loopCtx.scaffold.seed({
      stackBootstrapped: false,
      scaffoldEstablished: false,
      greenfieldMode: true
    });
    expect(tctx.loopCtx.resolveDoneGateEvidenceTierSync()).toBe("major");
    vi.mocked(runHarnessAutoVerification).mockClear();
    const traced: unknown[] = [];
    Object.assign(host, {
      responseMode: "code",
      finalQaGateMode: "proportional",
      id: "qa-trace-test",
      registry: { all: () => [] },
      transitionTurn: vi.fn(),
      emitTurnEndedToClient: vi.fn(),
      history: { addMessage: vi.fn(), addSystemNoticeOnce: vi.fn(), hasSystemNotice: () => false },
      recordRecovery: vi.fn(),
      owner: { getTodos: () => [] },
      recordOutcomeAwareQaNudge: vi.fn(() => qaNudgeEvent(true, 1)),
      traceRecorder: { record: (event: unknown) => traced.push(event) }
    });
    vi.mocked(buildOutstandingVerificationPlan).mockResolvedValue({
      autoChecks: ["workspace_verify_project"]
    });
    vi.mocked(runHarnessAutoVerification).mockResolvedValue({
      milestone: "final",
      results: [
        { check: "workspace_verify_project", success: true, summary: "passed", findings: [] }
      ],
      allPassed: true,
      message: "passed"
    });

    await runCompletionGates({
      host,
      tctx,
      discardCurrentAssistantTurn: vi.fn(),
      assistantText: "The app is ready."
    });

    expect(runHarnessAutoVerification).toHaveBeenCalled();
    expect(traced).toContainEqual(
      expect.objectContaining({
        type: "verification_check",
        check: "auto_verify:workspace_verify_project",
        outcome: "clean",
        submitId: "test-submit",
        agentId: "qa-trace-test"
      })
    );
  });
});

describe("runCompletionGates final verification that could not run", () => {
  const notRun = {
    check: "workspace_verify_project",
    success: false,
    summary: "Project verification partial — only 3 check(s) ran; 1 skipped.",
    findings: [],
    notChecked: [{ check: "test", reason: "npm-test unavailable" }]
  };
  const failedTest = {
    check: "workspace_verify_project",
    success: false,
    summary: "Project verification failed: test.",
    findings: [{ message: "test: Tests: 1 failed, 24 passed" }]
  };

  async function setup(results: unknown[], nudges: ReturnType<typeof qaNudgeEvent>[]) {
    const { host, tctx } = makeContext(await makeTempDir("mokun-qa-not-checked-"), {
      responseMode: "code",
      userMessage: "build the app"
    });
    const loopCtx = tctx.loopCtx;
    loopCtx.files.filesModifiedThisSession.set("src/app.ts", "workspace_create");
    loopCtx.scaffold.seed({
      stackBootstrapped: false,
      scaffoldEstablished: false,
      greenfieldMode: true
    });
    const nudge = vi.fn();
    for (const event of nudges) nudge.mockReturnValueOnce(event);
    Object.assign(host, {
      responseMode: "code",
      finalQaGateMode: "proportional",
      id: "qa-not-checked-test",
      registry: { all: () => [] },
      transitionTurn: vi.fn(),
      emitTurnEndedToClient: vi.fn(),
      owner: { getTodos: () => [] },
      history: { addMessage: vi.fn(), addSystemNoticeOnce: vi.fn(), hasSystemNotice: () => false },
      recordRecovery: vi.fn(),
      recordOutcomeAwareQaNudge: nudge
    });
    Object.assign(tctx, { modelProfile: { verification: "eager" } });
    vi.mocked(buildOutstandingVerificationPlan).mockResolvedValue({ autoChecks: [] });
    vi.mocked(runHarnessAutoVerification).mockResolvedValue({
      milestone: "final",
      results,
      allPassed: false,
      message: "not verified"
    } as Awaited<ReturnType<typeof runHarnessAutoVerification>>);
    const done = (discard = vi.fn()) =>
      runCompletionGates({
        host,
        tctx,
        discardCurrentAssistantTurn: discard,
        assistantText: "Everything is implemented and tested."
      });
    return { host, tctx, nudge, done };
  }

  it("delivers on the first attempt with the note, spending no nudge and withdrawing nothing", async () => {
    const { host, tctx, nudge, done } = await setup([notRun], []);
    const discard = vi.fn();

    const delivered = await done(discard);

    expect(delivered.kind).toBe("gates_passed");
    const deliveryText = delivered.kind === "gates_passed" ? (delivered.deliveryText ?? "") : "";
    expect(deliveryText).toContain("Everything is implemented and tested.");
    expect(deliveryText).toContain("Still open after this answer");
    expect(deliveryText).toContain("- [unverified] test: npm-test unavailable");
    expect(nudge).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalledWith("verification_incomplete");
    expect(tctx.loopCtx.activeRecoveryMode).toBeFalsy();
    expect(tctx.runBlocked).toBeFalsy();
    expect(host.activeRunControls.get("auto-verify")).toBeUndefined();
  });

  it("holds Done on a failing fact check exactly as before", async () => {
    const { tctx, nudge, done } = await setup(
      [failedTest],
      [qaNudgeEvent(true, 1), qaNudgeEvent(false, 3)]
    );

    expect(await done()).toEqual({ kind: "retry_turn" });
    expect(nudge.mock.calls[0]![0]).not.toHaveProperty("stalledLimit");

    const stopped = await done();
    expect(stopped.kind).toBe("complete");
    expect(tctx.runBlocked).toBe(true);
  });

  it("treats a check that did not run beside a failing one as a failure to repair", async () => {
    const { tctx, nudge, done } = await setup([notRun, failedTest], [qaNudgeEvent(false, 3)]);

    const stopped = await done();
    expect(nudge.mock.calls[0]![0]).not.toHaveProperty("stalledLimit");
    expect(stopped.kind).toBe("complete");
    expect(tctx.runBlocked).toBe(true);
  });
});

describe("runCompletionGates a last slice waiting for the final tier's evidence", () => {
  async function setup(tierRecordsEvidence: boolean) {
    const workspaceRoot = await makeTempDir("mokun-slice-final-tier-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(path.join(workspaceRoot, "src/app.ts"), "export const ready = true;\n", "utf8");
    const { host, tctx } = makeContext(workspaceRoot, {
      responseMode: "code",
      userMessage: "build the app"
    });
    const loopCtx = tctx.loopCtx;
    loopCtx.files.filesModifiedThisSession.set("src/app.ts", "workspace_create");
    loopCtx.plan.setSlicePlan({
      activeIndex: 0,
      slices: [
        {
          id: "build",
          title: "Build the app",
          allowedPatterns: ["src/app.ts"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_verify_project"]
        }
      ]
    });
    Object.assign(host, {
      responseMode: "code",
      finalQaGateMode: "proportional",
      id: "slice-final-tier-test",
      registry: { all: () => [{ name: "workspace_verify_project" }] },
      transitionTurn: vi.fn(),
      emitTurnEndedToClient: vi.fn(),
      owner: { getTodos: () => [] },
      history: { addMessage: vi.fn(), addSystemNoticeOnce: vi.fn(), hasSystemNotice: () => false },
      recordRecovery: vi.fn(),
      recordOutcomeAwareQaNudge: vi.fn(() => qaNudgeEvent(true, 1))
    });
    vi.mocked(buildOutstandingVerificationPlan).mockResolvedValue({
      autoChecks: ["workspace_verify_project"]
    });
    vi.mocked(runHarnessAutoVerification).mockImplementation(async () => {
      if (tierRecordsEvidence) {
        await recordVerificationEvidence({
          ledger: loopCtx.evidenceLedger,
          workspaceRoot,
          subjects: ["src/app.ts"],
          results: [
            { name: "workspace_verify_project", content: JSON.stringify({ success: true }) }
          ]
        });
      }
      return {
        milestone: "final",
        results: [
          { check: "workspace_verify_project", success: true, summary: "passed", findings: [] }
        ],
        allPassed: true,
        message: "passed"
      };
    });
    const done = () =>
      runCompletionGates({
        host,
        tctx,
        discardCurrentAssistantTurn: vi.fn(),
        assistantText: "The app is ready."
      });
    return { host, done };
  }

  it("delivers without a reminder or a note once the tier has produced the evidence", async () => {
    const { host, done } = await setup(true);
    const result = await done();
    expect(result).toMatchObject({ kind: "gates_passed" });
    expect(result).not.toHaveProperty("deliveryText");
    expect(host.recordOutcomeAwareQaNudge).not.toHaveBeenCalled();
  });

  it("asks for the work after the tier when it did not produce the evidence", async () => {
    const { host, done } = await setup(false);
    const result = await done();
    expect(result).toEqual({ kind: "retry_turn" });
    expect(host.recordOutcomeAwareQaNudge).toHaveBeenCalledTimes(1);
  });
});
