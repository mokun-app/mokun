/**
 * The project's Stop hook as a completion gate.
 *
 * It runs where every other completion gate runs, so the user's own check can
 * send the agent back to work: a block is a `stop_hook` guard decision (its own identity in traces and the
 * guard registry), the hook's reason lands in history as a durable notice
 * (append-only, once per distinct reason — it must outlive the one turn a
 * run control lives), the verification recovery mode carries the contract,
 * and the retry spends a finite budget; exhaustion ends the run as a harness
 * stop that keeps the answer. A hook that fails to run fails open.
 */

import { HARNESS_STOP_PROJECT_HOOK } from "../../../display-catalog/harness-stop.js";
import { RECOVERY_EVIDENCE_SCOPE } from "../../policy/recovery/recovery-evidence-scope.js";
import { buildVerificationBlockedRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { settleUnlessAborted } from "../../turn/tool-call/tool-executor.js";
import { completeAbortedTurn } from "./abort-summary.js";
import { retryAfterRecovery, stopWithAnswer } from "./complete-turn.js";
import { verificationOptOut } from "./completion-verification.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import { spendRecovery } from "../../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

/** The history-channel notice that carries the hook's reason to the model. */
export function formatStopHookNotice(reason: string): string {
  return `[PROJECT HOOK: Stop] The project's Stop hook did not accept completion:\n${reason}`;
}

const MAX_REASON_CHARS = 1_200;

/** Hook processes still running, by the abort signal of the run that started them. */
const runningHooks = new WeakMap<AbortSignal, Set<Promise<unknown>>>();

/** Records a started hook: a stopped run stops waiting for it, the process does not stop. */
export function trackStopHook<T>(run: AbortSignal, hook: Promise<T>): Promise<T> {
  const running = runningHooks.get(run) ?? new Set<Promise<unknown>>();
  runningHooks.set(run, running.add(hook));
  const done = (): void => {
    running.delete(hook);
  };
  void hook.then(done, done);
  return hook;
}

/**
 * Resolves once every Stop / SubagentStop hook of that run has ended (the
 * hook's own timeout bounds it): a hook may still be rewriting files after its
 * run was stopped, so the next run waits here before it starts.
 */
export async function whenStopHooksSettled(run: AbortSignal | undefined): Promise<void> {
  await Promise.allSettled([...((run && runningHooks.get(run)) ?? [])]);
}

export interface StopHookVerdict {
  blocked: boolean;
  reason?: string | undefined;
}

export type StopHookHost = RunControlHost &
  Parameters<typeof completeAbortedTurn>[0] &
  Pick<
    OrchestratorHost,
    "emitTurnEndedToClient" | "id" | "recordRecovery" | "transitionTurn" | "turnState"
  > &
  OwnerCallbacksHost<"runStopHook">;

export async function runStopHookGate(options: {
  host: StopHookHost;
  tctx: TurnContext;
  discardCurrentAssistantTurn: (auditCode?: string) => void;
  assistantText: string;
}): Promise<TurnOutcome | null> {
  const { host, tctx, assistantText } = options;
  // The hook runs the user's shell command: a cancelled run never starts it.
  if (tctx.abortSignal.aborted) return completeAbortedTurn(host, tctx, assistantText);
  if (!host.owner.runStopHook) return null;
  let verdict: StopHookVerdict;
  try {
    const runHook = host.owner.runStopHook;
    verdict = await settleUnlessAborted(
      tctx.abortSignal,
      () => trackStopHook(tctx.abortSignal, runHook(assistantText)),
      () => ({ blocked: false })
    );
  } catch (error) {
    console.warn("[stop-hook] hook failed to run; accepting completion:", error);
    return null;
  }
  // Stopped while the hook ran: its verdict belongs to nobody.
  if (tctx.abortSignal.aborted) return completeAbortedTurn(host, tctx, assistantText);
  if (!verdict.blocked) return null;

  const reason =
    (verdict.reason ?? "").trim().slice(0, MAX_REASON_CHARS) ||
    "The project Stop hook did not accept completion.";
  host.policyEngine.evaluate({
    guardId: "stop_hook",
    subject: "completion",
    refusal: { code: "stop_hook_blocked", body: reason }
  });
  const recovery = spendRecovery(host, RECOVERY_BUDGETS.stopHook, {
    kind: "verify_nudge",
    subject: "stop_hook",
    causeCode: "stop_hook_blocked",
    cause: reason,
    remedy: "address the Stop hook's reason, then finish"
  });
  if (!recovery.allowed) {
    // No discard: the stop text publishes the draft, so the answer appears there once.
    return stopWithAnswer(
      host,
      tctx,
      [HARNESS_STOP_PROJECT_HOOK, "", reason].join("\n"),
      "stop_hook",
      verificationOptOut("harness_stop"),
      assistantText
    );
  }
  const mode = buildVerificationBlockedRecoveryMode(
    "Completion is blocked by the project's Stop hook.",
    { evidenceScope: RECOVERY_EVIDENCE_SCOPE.outstandingVerification }
  );
  setStructuredRunControl(
    host,
    "stop-hook",
    {
      kind: "recovery-mode",
      mode,
      evidence: "Stop hook reason: see the [PROJECT HOOK: Stop] notice."
    },
    { oneShot: true }
  );
  options.discardCurrentAssistantTurn("stop_hook_blocked");
  // After the discard, so the notice follows the history the retry builds on.
  host.history.addSystemNoticeOnce(formatStopHookNotice(reason));
  return retryAfterRecovery(recovery);
}
