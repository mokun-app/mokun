import type { RunHandleHost } from "../host-run-state.js";
import { judgeObservationBatch } from "./execute-tools-repetition-guard.js";
import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import { type ToolGuardAndExecuteResult } from "./execute-tools-guard-and-run.js";
import { recordToolResults } from "./execute-tools-record-results.js";
import { type RecordToolResultsHost } from "./execute-tools-record-types.js";
import {
  runPostToolBatchEffects,
  type PostToolBatchHost,
  type PostToolBatchOutcome
} from "./execute-tools-post-batch.js";
import { recordUnrunCalls } from "./execute-tools-subagents.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import {
  observeTurnEfficiency,
  extractReadSubjectsFromToolCalls
} from "../turn-efficiency-advisor.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { applyTaskBudgetObservation } from "./task-budget-observe.js";
import { batchCountsAsMomentum } from "../tool-progress-classes.js";

/** Counts the batch toward the productive-turn streak and the active recovery's progress. */
function trackBatchMomentum(
  loopCtx: TurnContext["loopCtx"],
  regularCalls: readonly ProviderToolCall[],
  results: ToolGuardAndExecuteResult["results"]
): void {
  const productiveTurn = batchCountsAsMomentum(regularCalls, results);
  if (productiveTurn) {
    loopCtx.steering.noteProductiveTurn(Boolean(loopCtx.activeRecoveryMode));
  } else {
    loopCtx.steering.noteUnproductiveTurn();
  }
}

/**
 * Cross-turn efficiency: never batching, or researching without producing.
 * Structured advisory — both patterns are legal, just expensive.
 * Pass read subjects so expanding coverage is quieter than
 * stagnant re-reads of the same path.
 */
function adviseTurnEfficiency(
  host: RunControlHost,
  loopCtx: TurnContext["loopCtx"],
  regularCalls: readonly ProviderToolCall[]
): void {
  const efficiencyAdvice = observeTurnEfficiency(
    loopCtx.turnEfficiency,
    regularCalls.map((call) => ({
      name: call.function.name,
      arguments: call.function.arguments
    })),
    {
      loopCtx,
      readSubjects: extractReadSubjectsFromToolCalls(
        regularCalls.map((call) => ({
          name: call.function.name,
          arguments: call.function.arguments
        }))
      )
    }
  );
  if (efficiencyAdvice) {
    setStructuredRunControl(host, "turn-efficiency", efficiencyAdvice, {
      oneShot: true,
      family: "optimization_nudge"
    });
  }
}

type RecordedBatch = { outcome: TurnOutcome } | { outcome: null; postBatch: PostToolBatchOutcome };

export type RecordAndEffectsHost = RecordToolResultsHost &
  PostToolBatchHost &
  Parameters<typeof applyTaskBudgetObservation>[0] &
  Parameters<typeof recordUnrunCalls>[0] &
  Pick<OrchestratorHost, "history" | "loopGuard"> &
  RunHandleHost<"sinkGuard"> &
  OwnerCallbacksHost<"sessionShellGrants">;

/** Records the batch's results, tracks its progress, then runs the post-effects. */
export async function recordBatchAndRunEffects(
  host: RecordAndEffectsHost,
  tctx: TurnContext,
  guardAndRun: ToolGuardAndExecuteResult,
  spawnCalls: readonly ProviderToolCall[],
  content: string
): Promise<RecordedBatch> {
  const { loopCtx } = tctx;
  const { regularCalls } = guardAndRun;
  const recorded = await recordToolResults(
    host,
    tctx,
    regularCalls,
    guardAndRun.results,
    guardAndRun.guardSteerNotes
  );
  if (recorded.outcome) return { outcome: recorded.outcome };

  // The results are on the ledger: what the batch left in a file that takes effect on its own is
  // put back before a post-effect reads such a file from disk.
  const sinkNote = await host.run.sinkGuard.settleUnasked();
  if (sinkNote) host.history.addSystemNoticeOnce(sinkNote);

  trackBatchMomentum(loopCtx, regularCalls, guardAndRun.results);
  adviseTurnEfficiency(host, loopCtx, regularCalls);

  // Meter only — never returns a halt outcome.
  applyTaskBudgetObservation(host, tctx);

  // Feed the batch's outcome back to the loop guard so a later repeat of the
  // same call can be answered with what it returned instead of a bare "stop".
  host.loopGuard.rememberToolResults(
    regularCalls,
    recorded.results.map((row) => `${row.name}: ${row.modelContent}`).join(" | ")
  );
  // Every flag is read, so none is left for a later batch that reuses a call id.
  const ranInSandbox = regularCalls.filter((tc) =>
    host.owner.sessionShellGrants?.takeSandboxRun(tc.id)
  );
  if (ranInSandbox.length > 0) host.loopGuard.forgetRepeat(regularCalls);
  if (spawnCalls.length === 0) {
    judgeObservationBatch(host, tctx.loopCtx, regularCalls, recorded.results);
  }

  const postBatch = await runPostToolBatchEffects(
    host,
    tctx,
    regularCalls,
    spawnCalls,
    recorded.results,
    recorded.compactedResults,
    content
  );
  if (postBatch.outcome) return { outcome: postBatch.outcome };

  // A missing tool forced a surface refresh. Retry now that everything the
  // batch actually did has been recorded in history and in the post-effects
  // ledgers — the retry must not cost the work that already landed.
  if (recorded.retryAfterEffects) {
    recordUnrunCalls(
      host,
      spawnCalls,
      "the tool surface was refreshed first; call it again if it is still needed"
    );
    return { outcome: recorded.retryAfterEffects };
  }
  return { outcome: null, postBatch };
}
