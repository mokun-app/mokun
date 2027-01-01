/**
 * The completion gates that run after the final-turn gate pipeline has decided
 * the turn is a genuine final answer:
 * 1. deliverable fidelity
 * 2. **structural yield** (open work todos + unfinished slices) — code mode;
 *    a plan awaiting approval ends here (`answersWithPlan`)
 * 3. final verification tier (auto-verify of the outstanding plan) when
 *    `finalQaGateMode` permits the current evidence tier. Only fact checks
 *    (`checkBlocksDone`) hold Done; heuristic findings are reported, not
 *    enforced, and residual open work is delivered with a note after one
 *    reminder — Done is never a `blocked` stop on bookkeeping or heuristics.
 *
 * Structural yield matches peer harnesses' "no tool calls ⇒ candidate end" but
 * adds todos plus evidence-projected plan state as the continue signal (not
 * assistant-prose regex and not a stale model bookkeeping cursor).
 * Human pauses go through `request_user_input`.
 *
 * Every branch here emits ONE structured control: `kind: "recovery-mode"` with
 * the observation in `evidence`. Rendering a `RecoveryMode` and then wrapping it
 * in an `advisory` that restates `requiredNextAction` / `exitCondition` ships the
 * same contract twice in two vocabularies — see the red flags in
 * `docs/Harness-Intentional-Exceptions.md`. Everything the model must DO belongs
 * to the mode; the branch only supplies what it observed.
 */

import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import { buildDeliverableFidelityRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { HARNESS_STOP_DELIVERABLE_PARTIAL } from "../../../display-catalog/harness-stop.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import { retryAfterRecovery, stopWithAnswer } from "./complete-turn.js";
import type { completeAbortedTurn } from "./abort-summary.js";
import {
  runRecoveryObligationGate,
  type RecoveryObligationGateOptions
} from "./finalize-turn-recovery-obligations.js";
import { runFinalVerificationTier } from "./finalize-turn-final-verification.js";
import {
  answersWithPlan,
  mintGatesRan,
  requiresFinalVerificationTier,
  verificationOptOut,
  type VerificationEvidence
} from "./completion-verification.js";
import { composeAnswerWithNote, runStructuralYieldGate } from "./finalize-turn-open-work.js";
import type { FinalizePhaseHost } from "./phase-hosts.js";
import { spendRecovery } from "../../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

export type CompletionGatesResult =
  TurnOutcome | { kind: "gates_passed"; evidence: VerificationEvidence; deliveryText?: string };

export type CompletionGateHost = RunControlHost &
  Parameters<typeof stopWithAnswer>[0] &
  Parameters<typeof completeAbortedTurn>[0] &
  RecoveryObligationGateOptions["host"] &
  Pick<
    OrchestratorHost,
    | "eventEmitter"
    | "id"
    | "preRunTree"
    | "recordRecovery"
    | "registry"
    | "responseMode"
    | "unresolvedPartialDeliverables"
    | "workspaceRoot"
  > &
  OwnerCallbacksHost<"getActiveTodoObligationEpochId" | "getApprovalMode" | "getTodos"> &
  Pick<FinalizePhaseHost, "recordOutcomeAwareQaNudge">;

export interface CompletionGateOptions {
  host: CompletionGateHost;
  tctx: TurnContext;
  /**
   * Owned by `finalize-turn.ts` — it also restores the turn's output counters.
   * Returns false when the answer the user watched stream was kept visible
   * instead of taken back.
   */
  discardCurrentAssistantTurn: (auditCode?: string, options?: { recommitted?: boolean }) => boolean;
  /**
   * The model's final answer for this turn. Successful completion may deliver
   * it; a harness stop replaces the uncommitted draft with canonical status.
   */
  assistantText: string;
}

/**
 * Runs the deliverable-fidelity gate and the combined QA gate.
 *
 * Returns the turn outcome when a gate takes over the turn, or `gates_passed`
 * when every gate passed and the caller may complete normally.
 */
export async function runCompletionGates(
  options: CompletionGateOptions
): Promise<CompletionGatesResult> {
  const { host, tctx, discardCurrentAssistantTurn, assistantText } = options;
  const { loopCtx } = tctx;
  let acceptedWorkNote = loopCtx.steering.openWorkAcceptedNote;

  // ── Completion gates, in order ────────────────────────────────
  // Each gate returns its own structured control; the first that acts wins.
  const fidelityOutcome = runFidelityGate(options);
  if (fidelityOutcome) return fidelityOutcome;

  // Fact obligations of this run (open recoveries).
  const factGate = runRecoveryObligationGate({ host, tctx, discardCurrentAssistantTurn });
  if (factGate) return factGate;

  if (answersWithPlan(host, loopCtx)) {
    return { kind: "gates_passed", evidence: verificationOptOut("plan_awaits_approval") };
  }

  const finalTier = requiresFinalVerificationTier(host, loopCtx);
  const yielded = await runStructuralYieldGate(options, finalTier);
  if (yielded.kind !== "yield_passed") return yielded;
  if (yielded.acceptedNote !== undefined) acceptedWorkNote = yielded.acceptedNote;

  if (finalTier) {
    const finalTierOutcome = await runFinalVerificationTier(options);
    if (finalTierOutcome) return finalTierOutcome;
    acceptedWorkNote = loopCtx.steering.openWorkAcceptedNote;
    if (yielded.evidencePending) {
      // The tier produced the evidence the plan was waiting for; what it did not
      // produce is open work after all.
      const settled = await runStructuralYieldGate(options, false);
      if (settled.kind !== "yield_passed") return settled;
      if (settled.acceptedNote !== undefined) acceptedWorkNote = settled.acceptedNote;
    }
  }

  return {
    kind: "gates_passed",
    evidence: mintGatesRan(),
    ...(acceptedWorkNote
      ? { deliveryText: composeAnswerWithNote(assistantText, acceptedWorkNote) }
      : {})
  };
}

/** Unresolved partial deliverables: one budgeted retry with the airlock's remedy, then a harness stop. */
function runFidelityGate(options: CompletionGateOptions): TurnOutcome | null {
  const { host, tctx, discardCurrentAssistantTurn, assistantText } = options;
  if (host.unresolvedPartialDeliverables.size === 0) return null;
  host.transitionTurn("verifying", "fidelity_gate");
  const details = [...host.unresolvedPartialDeliverables.values()]
    .flatMap((outcome) => outcome.fidelity?.dropped ?? [])
    .map((drop) => `${drop.what}: ${drop.why}. Remedy: ${drop.remedy}`)
    .join("\n");
  const fidelityRecovery = spendRecovery(host, RECOVERY_BUDGETS.deliverableFidelity, {
    kind: "fidelity_nudge",
    subject: [...host.unresolvedPartialDeliverables.keys()].join(", "),
    causeCode: "deliverable_partial",
    cause: details || "requested deliverable units were not fully delivered",
    remedy: "retry the deliverable tool with corrected canonical input"
  });
  if (fidelityRecovery.allowed) {
    discardCurrentAssistantTurn("deliverable_partial");
    const mode = buildDeliverableFidelityRecoveryMode([
      ...host.unresolvedPartialDeliverables.keys()
    ]);
    setStructuredRunControl(
      host,
      "airlock-partial-deliverable",
      { kind: "recovery-mode", mode, ...(details ? { evidence: details } : {}) },
      { oneShot: true }
    );
    return retryAfterRecovery(fidelityRecovery);
  }
  const takenBack = discardCurrentAssistantTurn("deliverable_partial");
  // Terminal harness stop: publish one authoritative status, never a contradictory draft.
  // A draft the discard kept visible is already the user's one copy; the status rides beneath it alone.
  return stopWithAnswer(
    host,
    tctx,
    `${HARNESS_STOP_DELIVERABLE_PARTIAL(Math.max(0, fidelityRecovery.attempt - 1))}\n${details}`,
    "fidelity_exhausted",
    verificationOptOut("harness_stop"),
    takenBack ? assistantText : ""
  );
}
