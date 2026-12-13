/**
 * Budget accounting for a batch the harness itself refused.
 *
 * The rule, already stated by the pre-guard that first needed it: *a rejected
 * batch must not move the budget it was measured against.* A call that never
 * ran is not the model browsing, and it is not the model acting either.
 *
 * Two planes can reject a batch, and both are served from here.
 *
 * **Execution.** supply-chain shell policy, path boundary, permission deny —
 * these land after the counters have already moved, and the miss ran the other
 * way: `nextExploreOnlyTurns` returns 0 for any non-explore batch, so a single
 * refused `shell_exec` reset the explore streak to zero. Recognised via
 * the result's `harnessRefusal` fact (`callNeverRan`).
 *
 * **Pre-guard.** `exploreBudgetStep` is one of the ordered steps and later steps
 * can drop calls it already counted. The step registers a settlement with the
 * pre-guard spine (`runPreGuardSequence`), which re-charges the counters for the
 * calls that actually survive — a rejected batch restores the entry values, a
 * partially rejected one counts only its survivors — so a new guard inherits
 * the rule instead of having to remember it.
 *
 * A refusal that handed the streak and a fresh grant back would let the guard
 * finance its own bypass: the explore guard blocks two searches, the model
 * tries `shell_exec` for the same search, the refusal resets the streak, and the
 * next search is admitted.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { RetryTurn } from "./phases/complete-turn.js";
import { retryCause } from "./phases/complete-turn.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import type { VerificationBlockerFingerprint } from "../verification-enablement.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

export interface TurnBudgetSnapshot {
  exploreOnlyTurns: number;
  /** The explore streak's fingerprint identity moves with it — restore both or neither. */
  exploreBudgetFingerprint: VerificationBlockerFingerprint | null;
  exploreBudgetSubjects: string[];
}

export function captureBudgets(loopCtx: LoopTurnContext): TurnBudgetSnapshot {
  return loopCtx.explore.snapshot();
}

export function rollbackDeniedBudgets(
  loopCtx: LoopTurnContext,
  snapshot: TurnBudgetSnapshot
): void {
  loopCtx.explore.restore(snapshot);
}

/** A tool-call result row, with the fact that the harness wrote it in place of the tool's output. */
export type RefusalReadableResult = { harnessRefusal?: true };

/**
 * True when this call never reached its tool: a middleware (permission, policy),
 * the airlock or a handler's own policy refused it. The fact is stamped where
 * the refusal is created (`ExecutedToolResult.harnessRefusal`); the text is
 * never read, because a page, file or MCP server can print any prefix. A batch
 * the USER declined ran nothing, so it must not reset the explore streak either.
 */
export function callNeverRan(result: RefusalReadableResult | undefined): boolean {
  return result?.harnessRefusal === true;
}

/**
 * True when every regular call in the batch was refused by the harness, so
 * nothing the model asked for actually ran.
 *
 * Canonical name for the Class-B invariant ("a batch that never ran must not
 * have moved the budget / failure / work counters"). Prefer this at new call
 * sites; `batchWasFullyRefused` remains as the historical export.
 */
export function didOnlyRefuseAndNeverRun(
  regularCalls: ProviderToolCall[],
  results: Array<RefusalReadableResult | undefined>
): boolean {
  return batchWasFullyRefused(regularCalls, results);
}

/**
 * True when every regular call in the batch was refused by the harness, so
 * nothing the model asked for actually ran.
 */
export function batchWasFullyRefused(
  regularCalls: ProviderToolCall[],
  results: Array<RefusalReadableResult | undefined>
): boolean {
  if (regularCalls.length === 0) return false;
  return regularCalls.every((_call, index) => {
    return callNeverRan(results[index]);
  });
}

/**
 * Roll back read counters for individual calls that were execution-refused
 * Pre-guard survivors may have already widened `filesReadThisSession`
 * before the harness refused at the tool boundary.
 */
export function rollbackNeverRanReadCounters(
  loopCtx: LoopTurnContext,
  regularCalls: ProviderToolCall[],
  results: Array<RefusalReadableResult | undefined>
): void {
  for (let i = 0; i < regularCalls.length; i++) {
    if (!callNeverRan(results[i])) continue;
    const tc = regularCalls[i]!;
    if (tc.function.name !== "workspace_read" && tc.function.name !== "run_analysis") continue;
    const args = parseNormalizedToolArguments(tc.function.arguments, {
      toolName: tc.function.name
    });
    const paths: string[] = [];
    if (typeof args.path === "string" && args.path.trim()) paths.push(args.path.trim());
    if (typeof args.file === "string" && args.file.trim()) paths.push(args.file.trim());
    if (Array.isArray(args.paths)) {
      for (const p of args.paths) {
        if (typeof p === "string" && p.trim()) paths.push(p.trim());
      }
    }
    for (const p of paths) loopCtx.filesReadThisSession.delete(p);
  }
}
/** Roll back a counted turn only for a finite recovery retry. */
export function rollbackTurnForRecovery(loopCtx: LoopTurnContext, retry: RetryTurn): void {
  if (retryCause(retry).kind !== "recovery") {
    throw new Error("Only recovery retries may roll back turnCount");
  }
  loopCtx.output.rollbackTurn();
}
