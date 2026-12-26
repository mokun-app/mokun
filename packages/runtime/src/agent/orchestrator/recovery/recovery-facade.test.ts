import { describe, expect, it, vi } from "vitest";
import { RunHandleState } from "../host-run-state.js";
import { RecoveryEngine } from "../../turn/run/recovery-engine.js";
import { recordOutcomeAwareQaNudge, type RecoveryFacadeHost } from "./recovery-facade.js";
import type { VerificationBlockerFingerprint } from "../../verification-enablement.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { hostStub } from "../host-stub-test-support.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

const MAX_QA_GATE_ABSOLUTE = RECOVERY_BUDGETS.qaGate.absoluteLimit;
const OPEN_WORK_STALLED_LIMIT = RECOVERY_BUDGETS.qaGate.openWorkStalledLimit;

function submitInputOf(traceSubmitId: string): SubmitInputState {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace(traceSubmitId, undefined);
  return submitInput;
}

function makeHost(
  onRecoveryEvent?: (event: import("../../turn/run/recovery-engine.js").RecoveryEvent) => void
): RecoveryFacadeHost {
  const engine = new RecoveryEngine(onRecoveryEvent);
  const run = new RunHandleState();
  run.adoptRecoverySubmitId("submit-1");
  return hostStub<RecoveryFacadeHost>({
    id: "agent-test",
    run,
    submitInput: submitInputOf("submit-1"),
    recoveryEngine: engine
  });
}

function fp(checks: string[], findings: string[]): VerificationBlockerFingerprint {
  return {
    key: `${checks.join("|")}::${findings.join("||")}`,
    checks,
    findingKeys: findings
  };
}

describe("recordOutcomeAwareQaNudge", () => {
  it("publishes an externally denied decision once without spending the recovery budget", () => {
    const onRecoveryEvent = vi.fn();
    const host = makeHost(onRecoveryEvent);
    const loopCtx = {
      qaBlockerFingerprints: new Map<string, VerificationBlockerFingerprint>(),
      qaNudgeAbsoluteCounts: new Map<string, number>()
    };

    const denied = recordOutcomeAwareQaNudge(host, {
      subject: "strict_done",
      cause: "verification evidence remains missing",
      fingerprint: fp(["project_verify"], ["sum-range.js:missing"]),
      loopCtx,
      absoluteLimit: 0
    });

    expect(denied.allowed).toBe(false);
    expect(onRecoveryEvent).toHaveBeenCalledTimes(1);
    expect(onRecoveryEvent).toHaveBeenCalledWith(denied);
    expect(host.recoveryEngine.count(denied.budgetKey, denied.scope, denied.scopeId)).toBe(0);
  });

  it("resets stalled budget when blockers shrink", () => {
    const host = makeHost();
    const loopCtx = {
      qaBlockerFingerprints: new Map<string, VerificationBlockerFingerprint>(),
      qaNudgeAbsoluteCounts: new Map<string, number>()
    };
    const first = recordOutcomeAwareQaNudge(host, {
      subject: "final_auto_verify",
      cause: "fail a+b",
      fingerprint: fp(["a", "b"], ["a:1", "b:1"]),
      loopCtx
    });
    expect(first.allowed).toBe(true);
    const second = recordOutcomeAwareQaNudge(host, {
      subject: "final_auto_verify",
      cause: "fail a+b again",
      fingerprint: fp(["a", "b"], ["a:1", "b:1"]),
      loopCtx
    });
    expect(second.allowed).toBe(true);
    const thirdSame = recordOutcomeAwareQaNudge(host, {
      subject: "final_auto_verify",
      cause: "fail a+b third",
      fingerprint: fp(["a", "b"], ["a:1", "b:1"]),
      loopCtx
    });
    expect(thirdSame.allowed).toBe(false);

    // Improvement after hard stop on stalled budget still blocked by absolute?
    // Absolute is 3 so far; improvement should reset stalled and stay under absolute 5.
    const improved = recordOutcomeAwareQaNudge(host, {
      subject: "final_auto_verify",
      cause: "only a left",
      fingerprint: fp(["a"], ["a:1"]),
      loopCtx
    });
    expect(improved.allowed).toBe(true);
    expect(loopCtx.qaNudgeAbsoluteCounts.get("final_auto_verify")).toBe(4);
  });
});

describe("blocker progress is measured per subject (D2/D3)", () => {
  it('treats a switch between done-gate branches as "first", not progress', () => {
    const host = makeHost();
    const loopCtx = {
      qaBlockerFingerprints: new Map<string, VerificationBlockerFingerprint>(),
      qaNudgeAbsoluteCounts: new Map<string, number>()
    };

    // Three open todos, then a single failing check on a DIFFERENT branch.
    // Globally that is 3 → 1 and used to read as "improved", refunding the
    // stalled budget on no evidence at all.
    recordOutcomeAwareQaNudge(host, {
      subject: "open_work",
      cause: "three todos",
      fingerprint: fp(["open_work"], ["t:1", "t:2", "t:3"]),
      loopCtx
    });
    recordOutcomeAwareQaNudge(host, {
      subject: "final_auto_verify",
      cause: "one failing check",
      fingerprint: fp(["tsc"], ["tsc:1"]),
      loopCtx
    });

    expect(loopCtx.qaBlockerFingerprints.get("open_work")?.findingKeys).toHaveLength(3);
    expect(loopCtx.qaBlockerFingerprints.get("final_auto_verify")?.findingKeys).toHaveLength(1);
    expect(loopCtx.qaNudgeAbsoluteCounts.get("open_work")).toBe(1);
    expect(loopCtx.qaNudgeAbsoluteCounts.get("final_auto_verify")).toBe(1);
  });

  it("open_work until-done stalled limit allows more than two identical redirects", () => {
    const host = makeHost();
    const loopCtx = {
      qaBlockerFingerprints: new Map<string, VerificationBlockerFingerprint>(),
      qaNudgeAbsoluteCounts: new Map<string, number>()
    };
    const fingerprint = fp(["open_work"], ["slice:1"]);
    for (let i = 1; i <= MAX_QA_GATE_ABSOLUTE; i++) {
      const event = recordOutcomeAwareQaNudge(host, {
        subject: "open_work",
        cause: "same open slice",
        fingerprint,
        loopCtx,
        stalledLimit: MAX_QA_GATE_ABSOLUTE
      });
      expect(event.allowed).toBe(true);
    }
    const exhausted = recordOutcomeAwareQaNudge(host, {
      subject: "open_work",
      cause: "same open slice",
      fingerprint,
      loopCtx,
      stalledLimit: MAX_QA_GATE_ABSOLUTE
    });
    expect(exhausted.allowed).toBe(false);
  });

  it("does not spend one branch's absolute budget on the other branches (D3)", () => {
    const host = makeHost();
    const loopCtx = {
      qaBlockerFingerprints: new Map<string, VerificationBlockerFingerprint>(),
      qaNudgeAbsoluteCounts: new Map<string, number>()
    };
    // The completion-gate branches that spend the outcome-aware QA budget.
    const subjects = ["open_work", "final_auto_verify", "recovery_obligation"];

    // Each branch fires once and is repaired. Afterwards none of them may sit
    // at the absolute ceiling.
    for (const subject of subjects) {
      const event = recordOutcomeAwareQaNudge(host, {
        subject,
        cause: `${subject} blocker`,
        fingerprint: fp([subject], [`${subject}:1`]),
        loopCtx
      });
      expect(event.allowed).toBe(true);
      expect(loopCtx.qaNudgeAbsoluteCounts.get(subject)).toBe(1);
    }
  });
});

describe("a final check that did not run", () => {
  it("is reminded once; the identical outcome on the next Done spends no further nudge", () => {
    const host = makeHost();
    const loopCtx = {
      qaBlockerFingerprints: new Map<string, VerificationBlockerFingerprint>(),
      qaNudgeAbsoluteCounts: new Map<string, number>()
    };
    const nudge = () =>
      recordOutcomeAwareQaNudge(host, {
        subject: "final_auto_verify",
        cause: "test did not run",
        fingerprint: fp(["workspace_verify_project"], ["workspace_verify_project:not-run:test"]),
        loopCtx,
        stalledLimit: OPEN_WORK_STALLED_LIMIT
      });

    expect(nudge().allowed).toBe(true);
    expect(nudge().allowed).toBe(false);
  });
});
