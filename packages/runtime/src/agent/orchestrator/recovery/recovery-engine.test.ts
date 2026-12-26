import { describe, expect, it, vi } from "vitest";

import { RecoveryEngine } from "../../turn/run/recovery-engine.js";

const base = {
  kind: "loop_recovery" as const,
  causeCode: "repeated_call",
  budgetKey: "loop_global",
  scopeId: "submit-1",
  cause: "repeated",
  remedy: "change approach",
  scope: "submit" as const
};

describe("RecoveryEngine", () => {
  it("shares a global budget across different diagnostic subjects", () => {
    const engine = new RecoveryEngine();
    expect(engine.attempt({ ...base, subject: "workspace_read" }, 2)).toMatchObject({
      attempt: 1,
      allowed: true
    });
    expect(engine.attempt({ ...base, subject: "shell_exec" }, 2)).toMatchObject({
      attempt: 2,
      allowed: true
    });
    expect(engine.attempt({ ...base, subject: "web_fetch" }, 2)).toMatchObject({
      attempt: 3,
      allowed: false
    });
  });

  it("isolates overlapping scope identities and resets only the requested one", () => {
    const engine = new RecoveryEngine();
    engine.attempt({ ...base, subject: "x" }, 2);
    engine.attempt({ ...base, subject: "x", scopeId: "submit-2" }, 2);
    engine.reset("submit", "submit-1");
    expect(engine.count("loop_global", "submit", "submit-1")).toBe(0);
    expect(engine.count("loop_global", "submit", "submit-2")).toBe(1);
  });

  it("emits denied attempts for truthful terminal handling", () => {
    const sink = vi.fn();
    const engine = new RecoveryEngine(sink);
    const event = engine.attempt(
      {
        ...base,
        kind: "verify_nudge",
        subject: "qa",
        causeCode: "qa_failed",
        budgetKey: "qa_global"
      },
      0
    );
    expect(event.allowed).toBe(false);
    expect(sink).toHaveBeenCalledWith(event);
  });

  it("resets a recovered episode without clearing unrelated submit budgets", () => {
    const engine = new RecoveryEngine();
    engine.attempt({ ...base, subject: "repeat", budgetKey: "stream_repetition" }, 2);
    engine.attempt({ ...base, subject: "loop" }, 2);
    engine.resetBudget("stream_repetition", "submit", "submit-1");
    expect(engine.count("stream_repetition", "submit", "submit-1")).toBe(0);
    expect(engine.count("loop_global", "submit", "submit-1")).toBe(1);
  });
});

describe("RecoveryEngine ceiling", () => {
  it("charges window and ceiling with one attempt and publishes one event", () => {
    const onEvent = vi.fn();
    const engine = new RecoveryEngine(onEvent);
    const ceiling = { budgetKey: "loop_global:ceiling", limit: 2 };
    const first = engine.attempt({ ...base, subject: "a" }, 5, ceiling);
    expect(first).toMatchObject({ budgetKey: "loop_global", attempt: 1, allowed: true });
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(engine.count("loop_global:ceiling", "submit", "submit-1")).toBe(1);

    // A refund of the window never refunds the ceiling.
    engine.resetBudget("loop_global", "submit", "submit-1");
    engine.attempt({ ...base, subject: "a" }, 5, ceiling);
    const denied = engine.attempt({ ...base, subject: "a" }, 5, ceiling);
    expect(denied).toMatchObject({
      budgetKey: "loop_global:ceiling",
      attempt: 3,
      allowed: false,
      limit: 2
    });
    expect(onEvent).toHaveBeenCalledTimes(3);
  });
});
