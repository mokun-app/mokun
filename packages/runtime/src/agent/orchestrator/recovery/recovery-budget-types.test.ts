/**
 * The pairings the budget types reject. Typecheck enforces each
 * `@ts-expect-error`: the line below it must stay a compile error.
 */

import { describe, expect, it } from "vitest";

import {
  forSubject,
  RECOVERY_BUDGETS,
  withLimit,
  type RecoveryBudgetKey
} from "../../turn/run/recovery-budgets.js";
import type { LoopRecoveryRequest } from "../tool-call/tool-call-post-effects-context.js";
import { spendRecovery, type RecoveryIncident } from "../../turn/run/recovery-engine.js";

type Host = Parameters<typeof spendRecovery>[0];

function rejected(host: Host, incident: RecoveryIncident): unknown[] {
  const req = { subject: "s", cause: "c", remedy: "r" };
  const { mcpDown, transportStream, emptyResponse, stopHook, failingBatches } = RECOVERY_BUDGETS;
  const foreign = { budgetKey: emptyResponse.budgetKey, limit: stopHook.limit };
  // @ts-expect-error a keyed entry has no key until `forSubject`
  const keyless: LoopRecoveryRequest = { ...req, ...mcpDown };
  // @ts-expect-error a resolved entry has no limit until `withLimit`
  const limitless: LoopRecoveryRequest = { ...req, ...transportStream };
  // @ts-expect-error a fixed limit cannot be overridden
  const overridden = withLimit(emptyResponse, 60);
  // @ts-expect-error key and limit cannot be assembled by hand
  const assembled = spendRecovery(host, foreign, incident);
  // @ts-expect-error this entry's ceiling needs its resolved limit too
  const ceilingless = withLimit(failingBatches, 3);
  // @ts-expect-error not the key of any declared budget
  const misspelt: RecoveryBudgetKey = "compaction:preflght:1";
  return [keyless, limitless, overridden, assembled, ceilingless, misspelt];
}

describe("recovery budget types", () => {
  it("accepts the same shapes once the table has built them", () => {
    const keyed = forSubject(RECOVERY_BUDGETS.mcpDown, "jira");
    const resolved = withLimit(RECOVERY_BUDGETS.failingBatches, 3, 6);
    const key: RecoveryBudgetKey = "compaction:preflight:1";
    expect([keyed.budgetKey, resolved.ceiling?.limit, key, typeof rejected]).toEqual([
      "mcp_infrastructure_down:jira",
      6,
      "compaction:preflight:1",
      "function"
    ]);
  });
});
