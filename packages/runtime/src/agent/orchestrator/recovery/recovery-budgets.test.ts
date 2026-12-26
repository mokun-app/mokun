import { describe, expect, it, vi } from "vitest";

import { RECOVERY_BUDGETS, toolBatchRefundKeys } from "../../turn/run/recovery-budgets.js";
import { MAX_RECOVERY_LIMIT } from "../phases/complete-turn.js";
import { spendRecovery, type RecoveryIncident } from "./recovery-facade.js";

interface Declared {
  budgetKey?: string;
  keyPrefix?: string;
  limit?: number;
  ceiling?: { budgetKey: string; limit?: number };
  openWorkStalledLimit?: number;
  absoluteLimit?: number;
  totalLimit?: number;
  singleSteerLimit?: number;
}

const entries: [string, Declared][] = Object.entries(RECOVERY_BUDGETS);

describe("recovery budget table", () => {
  it("declares every key once", () => {
    const keys = entries.flatMap(([, budget]) => [
      ...(budget.budgetKey ? [budget.budgetKey] : []),
      ...(budget.keyPrefix ? [budget.keyPrefix] : []),
      ...(budget.ceiling ? [budget.ceiling.budgetKey] : [])
    ]);
    expect(new Set(keys).size).toBe(keys.length);
    for (const [name, budget] of entries) {
      expect(Boolean(budget.budgetKey) !== Boolean(budget.keyPrefix), name).toBe(true);
    }
  });

  it("keeps every static limit a positive integer within the retry bound", () => {
    for (const [name, budget] of entries) {
      const limits = [
        budget.limit,
        budget.ceiling?.limit,
        budget.openWorkStalledLimit,
        budget.absoluteLimit,
        budget.totalLimit,
        budget.singleSteerLimit
      ].filter((limit) => limit !== undefined);
      for (const limit of limits) {
        expect(Number.isInteger(limit) && limit > 0, name).toBe(true);
        expect(limit, name).toBeLessThanOrEqual(MAX_RECOVERY_LIMIT);
      }
    }
  });

  it("leaves only the serving-class and provider budgets without a limit", () => {
    expect(
      entries.filter(([, budget]) => budget.limit === undefined).map(([name]) => name)
    ).toEqual(["reasoningOnly", "transportStream", "failingBatches", "writeChurn"]);
  });

  it("gives back exactly the in-a-row windows after a tool batch", () => {
    expect(toolBatchRefundKeys()).toEqual([
      "reasoning_only",
      "empty_response",
      "stream_repetition",
      "transport_stream"
    ]);
  });

  it("spends the declared key, limit and ceiling in one attempt", () => {
    const recordRecovery = vi.fn();
    const incident: RecoveryIncident = {
      kind: "loop_recovery",
      subject: "s",
      causeCode: "c",
      cause: "because",
      remedy: "act"
    };
    spendRecovery({ recordRecovery }, RECOVERY_BUDGETS.steeringEcho, incident);
    spendRecovery({ recordRecovery }, RECOVERY_BUDGETS.streamRepetition, incident);
    expect(recordRecovery.mock.calls).toStrictEqual([
      [{ ...incident, budgetKey: "steering_echo", scope: "submit" }, 2],
      [
        { ...incident, budgetKey: "stream_repetition", scope: "submit" },
        3,
        { budgetKey: "stream_repetition:ceiling", limit: 6 }
      ]
    ]);
  });
});
