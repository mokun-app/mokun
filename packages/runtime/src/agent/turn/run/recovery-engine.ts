/**
 * Counting recovery attempts against the declared budgets
 * (`recovery-budgets.ts`), for the main loop's submit and for each sub-agent
 * run.
 */

import type { RecoveryBudget, RecoveryBudgetKey } from "./recovery-budgets.js";
import type { RecoveryKind, RecoveryScope, RecoveryEvent } from "./recovery-event.js";

/**
 * A second budget charged with the same attempt that NOTHING refunds — for a
 * window budget that is refunded (a tool refresh resets `reasoning_only`) or
 * minted per subject (`truncated_write:<path>`), which is otherwise only finite
 * per window.
 */
export interface RecoveryCeiling {
  budgetKey: string;
  limit: number;
}

export class RecoveryEngine {
  private readonly attempts = new Map<
    string,
    { count: number; scope: RecoveryScope; scopeId: string }
  >();

  constructor(private readonly onEvent?: (event: RecoveryEvent) => void) {}

  /**
   * Spend one attempt and publish ONE event. With a ceiling, the ceiling is
   * charged first; once it is exhausted the event is denied on the ceiling key
   * (and the window is not charged). Otherwise both budgets were charged and
   * the event reports the window.
   */
  attempt(
    input: Omit<RecoveryEvent, "attempt" | "allowed" | "limit">,
    limit: number,
    ceiling?: RecoveryCeiling
  ): RecoveryEvent {
    if (ceiling) {
      const ceilingAttempt = this.charge(ceiling.budgetKey, input.scope, input.scopeId);
      if (ceilingAttempt > ceiling.limit) {
        const denied: RecoveryEvent = {
          ...input,
          budgetKey: ceiling.budgetKey,
          attempt: ceilingAttempt,
          allowed: false,
          limit: ceiling.limit
        };
        this.onEvent?.(denied);
        return denied;
      }
    }
    const attempt = this.charge(input.budgetKey, input.scope, input.scopeId);
    const event: RecoveryEvent = { ...input, attempt, allowed: attempt <= limit, limit };
    if (!(event.countOnly && event.allowed)) this.onEvent?.(event);
    return event;
  }

  private charge(budgetKey: string, scope: RecoveryScope, scopeId: string): number {
    const key = this.key(budgetKey, scope, scopeId);
    const attempt = (this.attempts.get(key)?.count ?? 0) + 1;
    this.attempts.set(key, { count: attempt, scope, scopeId });
    return attempt;
  }

  /** Publish an externally decided denial without spending this engine's budget. */
  publishDeniedDecision(event: RecoveryEvent): RecoveryEvent {
    if (event.allowed) throw new Error("Only denied recovery decisions can be published directly.");
    this.onEvent?.(event);
    return event;
  }

  count(budgetKey: string, scope: RecoveryScope, scopeId: string): number {
    return this.attempts.get(this.key(budgetKey, scope, scopeId))?.count ?? 0;
  }

  reset(scope: RecoveryScope, scopeId?: string): void {
    for (const [key, entry] of this.attempts) {
      if (entry.scope === scope && (scopeId === undefined || entry.scopeId === scopeId)) {
        this.attempts.delete(key);
      }
    }
  }

  resetBudget(budgetKey: string, scope: RecoveryScope, scopeId: string): void {
    this.attempts.delete(this.key(budgetKey, scope, scopeId));
  }

  private key(budgetKey: string, scope: RecoveryScope, scopeId: string): string {
    return JSON.stringify([budgetKey, scope, scopeId]);
  }
}

declare const spentFromBudget: unique symbol;

/** One attempt on its way to the engine; only `spendRecovery` makes one. */
export type RecoveryAttempt = Omit<
  RecoveryEvent,
  "attempt" | "allowed" | "limit" | "scopeId" | "budgetKey"
> & { budgetKey: RecoveryBudgetKey; readonly [spentFromBudget]: true };

/** What happened; the budget names the key and the limits. */
export type RecoveryIncident = Pick<
  RecoveryEvent,
  "kind" | "subject" | "causeCode" | "cause" | "remedy" | "countOnly"
>;

/** What an attempt is charged to: the main loop's host, or a sub-agent run's own budgets. */
export interface RecoverySpender {
  recordRecovery(input: RecoveryAttempt, limit: number, ceiling?: RecoveryCeiling): RecoveryEvent;
}

/** Spend one attempt of a declared budget (`RECOVERY_BUDGETS`). */
export function spendRecovery(
  spender: RecoverySpender,
  budget: RecoveryBudget,
  incident: RecoveryIncident
): RecoveryEvent {
  const input = {
    ...incident,
    budgetKey: budget.budgetKey,
    scope: "submit" as const
  } as RecoveryAttempt;
  return budget.ceiling
    ? spender.recordRecovery(input, budget.limit, budget.ceiling)
    : spender.recordRecovery(input, budget.limit);
}

const RUN_SCOPE_ID = "run";

/**
 * The budgets of one run on an engine of its own: nothing it spends or gives
 * back touches another run's. The "submit" scope of its attempts is the run.
 */
export class RunRecovery implements RecoverySpender {
  private readonly engine = new RecoveryEngine();

  recordRecovery(input: RecoveryAttempt, limit: number, ceiling?: RecoveryCeiling): RecoveryEvent {
    return this.engine.attempt({ ...input, scopeId: RUN_SCOPE_ID }, limit, ceiling);
  }

  giveBack(budgetKeys: readonly RecoveryBudgetKey[]): void {
    for (const budgetKey of budgetKeys) {
      this.engine.resetBudget(budgetKey, "submit", RUN_SCOPE_ID);
    }
  }
}

export type { RecoveryKind, RecoveryScope, RecoveryEvent };
