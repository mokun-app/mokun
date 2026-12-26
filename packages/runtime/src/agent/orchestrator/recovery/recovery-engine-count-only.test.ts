import { describe, expect, it } from "vitest";
import { RecoveryEngine, type RecoveryEvent } from "../../turn/run/recovery-engine.js";

const base = {
  kind: "loop_recovery" as const,
  subject: "batches",
  causeCode: "demo_total",
  budgetKey: "demo:total",
  scopeId: "submit-1",
  cause: "demo",
  remedy: "demo",
  scope: "submit" as const
};

describe("a count-only recovery attempt", () => {
  it("charges the budget without publishing until the budget denies", () => {
    const published: RecoveryEvent[] = [];
    const engine = new RecoveryEngine((event) => published.push(event));
    for (let i = 0; i < 2; i++) engine.attempt({ ...base, countOnly: true }, 2);
    expect(published).toEqual([]);
    expect(engine.count("demo:total", "submit", "submit-1")).toBe(2);
    const denied = engine.attempt({ ...base, countOnly: true }, 2);
    expect(denied.allowed).toBe(false);
    expect(published).toEqual([denied]);
  });
});
