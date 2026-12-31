/**
 * Single per-submit reset owner: `beginSubmit` opens the submit (recovery scope,
 * spine, policy, prompt stability) and resets orchestrator-instance counters and
 * one-shot flags. `resetSubmitScopedState` is the counter subset the session
 * reset (`orchestrator-reset.ts`) also uses.
 *
 * The dialect latch is session-scoped: submits preserve it, while three clean
 * submits make it eligible to decay at the next compaction.
 */

import { randomUUID } from "node:crypto";

import type { OwnerCallbacksHost } from "./host-owner-callbacks.js";
import type { DialectLatchState } from "./host-dialect-state.js";
import type { SubmitCounterState } from "./host-submit-counters-state.js";
import type { SpineFacadeHost } from "./orchestrator-spine-facade.js";

export interface DialectLatchHost {
  readonly dialect: DialectLatchState;
}

/** Release a session dialect only at a compaction boundary after three clean submits. */
export function decayDialectLatchAfterCompaction(host: DialectLatchHost): boolean {
  const latch = host.dialect;
  if (latch.dialectLatchCleanSubmits < 3) {
    if (latch.structuredToolFallbackActive || latch.inbandDialectActive !== undefined) {
      // The bridge may have removed the old notice; let the structured-mode
      // surface add it back on the next assembled request.
      latch.forgetInstruction();
    }
    return false;
  }
  latch.reset();
  return true;
}

/** Only the transitions owned by the submit lifecycle, not the entire loop host. */
export interface SubmitResetHost {
  readonly submitCounters: SubmitCounterState;
  readonly dialect: DialectLatchState;
  readonly unresolvedPartialDeliverables: { clear(): void };
  /** Files sub-agents created — "already created" is a fact about THIS submit. */
  readonly _filesCreatedBySubAgents: { clear(): void };
  readonly loopGuard: { reset(): void };
  clearPendingPermissionCallIds(): void;
}

/** Reset every submit-scoped counter / latch on the orchestrator host. */
export function resetSubmitScopedState(host: SubmitResetHost): void {
  const dialectLatched =
    host.dialect.structuredToolFallbackActive || host.dialect.inbandDialectActive !== undefined;
  if (!dialectLatched) {
    host.dialect.resetCleanSubmits();
  } else if (host.submitCounters.malformedToolJsonStrikes === 0) {
    host.dialect.countCleanSubmit();
  } else {
    host.dialect.resetCleanSubmits();
  }
  host.submitCounters.resetLoopRecoveries();
  host.loopGuard.reset();
  host.submitCounters.resetStreamRepetition();
  host.submitCounters.clearRepetitionSampling();
  host.submitCounters.resetWebCollectionFallback();
  host.unresolvedPartialDeliverables.clear();
  host._filesCreatedBySubAgents.clear();
  host.submitCounters.resetMalformedToolJson();
  host.clearPendingPermissionCallIds();
}

export interface SubmitBeginHost
  extends SubmitResetHost, SpineFacadeHost, OwnerCallbacksHost<"sessionShellGrants"> {
  readonly policyEngine: { reset(): void };
}

/**
 * Open one user submit. Recovery budgets are scoped to the submit id, so the
 * previous submit's budgets are released before the new scope is minted.
 */
export function beginSubmit(host: SubmitBeginHost): void {
  if (host.run.activeRecoverySubmitId) {
    host.recoveryEngine.reset("submit", host.run.activeRecoverySubmitId);
  }
  host.run.adoptRecoverySubmitId(host.submitInput.traceSubmitId || randomUUID());
  host.submitCounters.resetProvenanceNearMisses();
  host.submitCounters.resetCancelledShellTasks();
  host.promptStability.beginSubmit();
  host.turnState.beginSubmit();
  host.policyEngine.reset();
  host.owner.sessionShellGrants?.refusedReads.userWrote();
  resetSubmitScopedState(host);
}
