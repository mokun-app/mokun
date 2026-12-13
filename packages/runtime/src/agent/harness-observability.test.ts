import { describe, expect, it } from "vitest";
import {
  applyPolicyDecisionToObservability,
  applyRecoveryToObservability,
  applyToolOutcomeToObservability,
  emptyHarnessObservability
} from "./harness-observability.js";

describe("harness-observability", () => {
  it("sets an inline notice only for rollback recoveries", () => {
    const base = emptyHarnessObservability();
    const rolledBack = applyRecoveryToObservability(base, {
      kind: "rollback",
      subject: "src/app.ts",
      causeCode: "x",
      budgetKey: "x",
      scopeId: "s",
      attempt: 1,
      cause: "the write lost the race",
      remedy: "re-apply the change",
      scope: "submit",
      allowed: true,
      limit: 2
    });
    expect(rolledBack.inlineNotice).toMatch(/rolled back/i);
    expect(rolledBack.observability.rollbacks).toBe(1);

    const retry = applyRecoveryToObservability(base, {
      kind: "provider_retry",
      subject: "llm",
      causeCode: "x",
      budgetKey: "x",
      scopeId: "s",
      attempt: 1,
      cause: "timeout",
      remedy: "retry",
      scope: "submit",
      allowed: true,
      limit: 2
    });
    expect(retry.inlineNotice).toBeUndefined();
    expect(retry.observability.recoveryEvents).toBe(1);
  });

  it("counts fidelity warnings from ok_partial outcomes", () => {
    const next = applyToolOutcomeToObservability(emptyHarnessObservability(), {
      status: "ok_partial",
      fidelity: {
        requested: { units: 2 },
        delivered: { units: 1 },
        normalizations: ["coerced rows"],
        dropped: [{ what: "row", why: "empty", remedy: "retry" }]
      }
    });
    expect(next.normalizations).toBe(1);
    expect(next.fidelityWarnings).toBe(1);
  });

  it("records demotion inline notice for repeated recoverable blocks", () => {
    const update = applyPolicyDecisionToObservability(emptyHarnessObservability(), {
      guardId: "shell-write",
      subject: "file",
      configuredTier: "recoverable_block",
      verdict: { kind: "steer", note: "enough" },
      incident: {
        guardId: "shell-write",
        subject: "file",
        reason: "repeated_recoverable_block",
        at: Date.now()
      }
    });
    expect(update.observability.demotions).toBe(1);
    expect(update.inlineNotice).toMatch(/relaxed/i);
  });
});
