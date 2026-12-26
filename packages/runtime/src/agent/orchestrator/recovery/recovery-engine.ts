import type { RecoveryKind, RecoveryScope, RecoveryEvent } from "../../turn/run/recovery-event.js";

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

export type { RecoveryKind, RecoveryScope, RecoveryEvent };
