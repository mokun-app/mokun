/**
 * Which verification a completed turn carries. `VerificationEvidence` is
 * branded: a turn that skipped the gates says why (`verificationOptOut`), and
 * only the completion gates mint `gates_ran`. Also whether the final
 * verification tier runs at all, which both the gates and the open-work
 * acceptance ask.
 */

import type { OrchestratorHost, TurnContext } from "./types.js";
import type { FinalizePhaseHost } from "./phase-hosts.js";
import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";

const GATES: unique symbol = Symbol("verification-gates");

export type VerificationOptOut =
  | "chat_mode_no_writes"
  | "structural_gates_only"
  | "plan_awaits_approval"
  | "aborted"
  | "harness_stop";

export type VerificationEvidence =
  | { readonly [GATES]: true; tier: "gates_ran" }
  | { readonly [GATES]: true; tier: "opt_out"; reason: VerificationOptOut };

export function verificationOptOut(reason: VerificationOptOut): VerificationEvidence {
  return { tier: "opt_out", reason, [GATES]: true };
}

/** The evidence of a turn whose completion gates all ran; only `runCompletionGates` mints it. */
export function mintGatesRan(): VerificationEvidence {
  return { tier: "gates_ran", [GATES]: true };
}

/**
 * Whether the final verification tier (auto-verify of the outstanding plan)
 * must run before `{ kind: "complete" }`.
 *
 * Every Done path runs this, including early `deliver` and steer-accepted
 * Done. The proportional product default keeps post-write auto-verify for all
 * writes and runs this final tier only for the existing `major` evidence tier.
 * `"off"` (prompt eval, transcript replay) skips it.
 *
 * Structural yield (open todos / unfinished slices) is separate — see
 * {@link shouldEnforceStructuralYieldGate}.
 */
export function requiresFinalVerificationTier(
  host: Pick<FinalizePhaseHost, "finalQaGateMode">,
  loopCtx: TurnContext["loopCtx"]
): boolean {
  return (
    host.finalQaGateMode === "proportional" && loopCtx.resolveDoneGateEvidenceTierSync() === "major"
  );
}

/**
 * The answer is a plan the user has yet to approve: plan mode, and this run
 * changed no file. Its steps are open because nobody approved them, so they are
 * neither unfinished work to send the model back to nor something to verify.
 */
export function answersWithPlan(
  host: OwnerCallbacksHost<"getApprovalMode">,
  loopCtx: Pick<TurnContext["loopCtx"], "files">
): boolean {
  return (
    host.owner.getApprovalMode?.() === "plan" && loopCtx.files.filesModifiedThisSession.size === 0
  );
}

/** Code mode always ran structural yield; chat's no-write path did not. */
export function noFinalVerificationOptOut(
  responseMode: OrchestratorHost["responseMode"]
): VerificationOptOut {
  return responseMode === "code" ? "structural_gates_only" : "chat_mode_no_writes";
}
