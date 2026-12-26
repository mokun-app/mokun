/** The one escalation of a tool loop past its abort threshold, shared by the loop detectors. */

import type { RecoveryModeState } from "../../policy/recovery/recovery-mode.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { retryAfterRecovery, stopWithAnswer } from "./complete-turn.js";
import { verificationOptOut } from "./completion-verification.js";
import type { ExecutePhaseHost } from "./phase-hosts.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import { spendRecovery } from "../../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS, withLimit } from "../../turn/run/recovery-budgets.js";

export type LoopEscalationHost = RunControlHost &
  Parameters<typeof stopWithAnswer>[0] &
  Pick<OrchestratorHost, "eventEmitter" | "id" | "loopGuard" | "recordRecovery"> &
  Pick<ExecutePhaseHost, "invokeLoopRecovery" | "maxLoopRecoveries"> &
  SubmitCountersHost<"loopRecoveryCount" | "noteLoopRecovery">;

/** What one stuck-loop detector hands to the shared escalation. */
export interface StuckLoop {
  /** The tool names of the stuck batch, as the budget and the router name it. */
  stuckOn: string;
  causeCode: string;
  cause: string;
  /** Arguments of the `loop_recovery` step the client shows. */
  stepArguments: string;
  /** What the recovery router is told about the loop. */
  description: string;
  /** The stop when the budget is spent. */
  exhausted: (limit: number) => { text: string; reason: string };
  /** Runs before that stop. */
  beforeExhaustedStop?: () => void;
  /** Runs once the router has answered, before the mode is built. */
  afterDiagnosis?: () => void;
  buildMode: (diagnosis: string) => RecoveryModeState;
  /** Runs once the recovery mode is armed. */
  afterArmed?: () => void;
}

/**
 * A loop past its abort threshold: charge the shared `loop_global` budget,
 * show the recovery step, ask the router for a different approach, arm the
 * recovery mode it leads to and retry. Stops with the answer when the budget
 * is spent.
 */
export async function escalateStuckLoop(
  host: LoopEscalationHost,
  tctx: TurnContext,
  loop: StuckLoop
): Promise<TurnOutcome> {
  const loopRecovery = spendRecovery(
    host,
    withLimit(RECOVERY_BUDGETS.loopGlobal, host.maxLoopRecoveries),
    {
      kind: "loop_recovery",
      subject: loop.stuckOn,
      causeCode: loop.causeCode,
      cause: loop.cause,
      remedy: "ask the recovery router for a different approach"
    }
  );
  host.submitCounters.noteLoopRecovery(loopRecovery.attempt);
  if (!loopRecovery.allowed) {
    loop.beforeExhaustedStop?.();
    const stop = loop.exhausted(loopRecovery.limit);
    return stopWithAnswer(host, tctx, stop.text, stop.reason, verificationOptOut("harness_stop"));
  }
  host.eventEmitter.emit({
    type: "tool_call",
    orchestratorId: host.id,
    toolName: "loop_recovery",
    toolCallId: `recovery-${host.submitCounters.loopRecoveryCount}`,
    arguments: loop.stepArguments
  });
  const diagnosis = await host.invokeLoopRecovery(loop.stuckOn, loop.description, tctx.role);
  loop.afterDiagnosis?.();
  const mode = loop.buildMode(diagnosis);
  setStructuredRunControl(host, "recovery-mode", { kind: "recovery-mode", mode }, { ttlTurns: 3 });
  loop.afterArmed?.();
  host.loopGuard.reset();
  return retryAfterRecovery(loopRecovery);
}
