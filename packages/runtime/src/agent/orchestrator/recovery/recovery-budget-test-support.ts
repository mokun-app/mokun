/**
 * For tests only: budgets and attempts with invented keys or loose numbers,
 * which product code cannot make.
 */

import type { RecoveryBudget, RecoveryBudgetKey } from "../../turn/run/recovery-budgets.js";
import type { RecoveryAttempt } from "../../turn/run/recovery-engine.js";

export function testBudget(
  budgetKey: string,
  limit: number,
  ceiling?: { budgetKey: string; limit: number }
): RecoveryBudget {
  return {
    budgetKey: budgetKey as RecoveryBudgetKey,
    limit,
    ...(ceiling ? { ceiling } : {})
  } as RecoveryBudget;
}

export function testAttempt(
  input: Omit<RecoveryAttempt, (keyof RecoveryAttempt & symbol) | "budgetKey"> & {
    budgetKey: string;
  }
): RecoveryAttempt {
  return input as RecoveryAttempt;
}
