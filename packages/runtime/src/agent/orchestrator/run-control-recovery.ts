/**
 * Recovery-mode admission for the run-control plane: a `recovery-mode` control
 * is published only through the same arming verdict that owns the contract
 * slot (`LoopTurnContext.armRecoveryMode`).
 */

import type { RunControlState } from "./phases/run-control-types.js";
import { isTransientRecoveryMode } from "../policy/recovery/recovery-mode.js";
import type { RunControlHost, RunControlOptions } from "./run-controls.js";

/**
 * Recovery state and its model-facing voice are one transaction. The recovery
 * classifier may demote a mode for capable/hosted serving or reject it when
 * its evidence is stale; callers must not be able to re-promote either result
 * merely by passing a `recovery-mode` control to this plane.
 */
export function resolveRecoveryRunControl(
  loopCtx: RunControlHost["run"]["activeLoopCtx"],
  state: Extract<RunControlState, { kind: "recovery-mode" }>,
  options?: RunControlOptions
): { state: RunControlState; options?: RunControlOptions } | undefined {
  if (!loopCtx) return { state, ...(options ? { options } : {}) };

  const result = loopCtx.armRecoveryMode(state.mode);
  if (result.outcome === "armed") return { state, ...(options ? { options } : {}) };
  if (result.outcome === "steered")
    return demoteRecoveryToAdvisory(state, options, "optimization_nudge");
  // A transient mode (malformed stream, provider/transport retry) describes the
  // LAST generation, not a task contract, so it never takes the contract slot
  // from an active mode. It is still served once, unarmed, as the turn's
  // recovery voice so the model learns why the generation was cut; the standing
  // contract keeps its state and speaks again on the next turn.
  if (isTransientRecoveryMode(state.mode.kind)) {
    return demoteRecoveryToAdvisory(state, options, "recovery");
  }
  // A precedence skip (the slot is held by another contract) still speaks once:
  // the caller has usually paid the attempt and discarded the turn, and
  // silence made the retry byte-identical — a deterministic loop that burned
  // three budgeted attempts in one night eval. An evidence-not-live arm keeps
  // its silence instead: its premise never held, and its guidance could
  // mislead (e.g. bootstrapping a workspace that is not empty).
  if (
    result.reason === "active_contract_stands" ||
    result.reason === "verification_blocked_owns_subject"
  ) {
    return demoteRecoveryToAdvisory(state, options, "recovery");
  }
  return undefined;
}

/** One-shot projection of a mode that does not hold the contract slot. */
function demoteRecoveryToAdvisory(
  state: Extract<RunControlState, { kind: "recovery-mode" }>,
  options: RunControlOptions | undefined,
  family: "optimization_nudge" | "recovery"
): { state: RunControlState; options?: RunControlOptions } {
  const evidenceScope = [state.mode.evidenceScope, state.evidence].filter(Boolean).join("; ");
  return {
    state: {
      kind: "advisory",
      family,
      summary: state.mode.summary,
      requiredNextAction: state.mode.requiredNextAction,
      ...(state.mode.allowedToolFamilies
        ? { allowedToolFamilies: state.mode.allowedToolFamilies }
        : {}),
      ...(state.mode.forbiddenPatterns ? { forbiddenPatterns: state.mode.forbiddenPatterns } : {}),
      exitCondition: state.mode.exitCondition,
      ...(evidenceScope ? { evidenceScope } : {})
    },
    options: {
      ...options,
      oneShot: options?.oneShot ?? true,
      ttlTurns: options?.ttlTurns ?? 1
    }
  };
}

/**
 * Where a control publishes. A recovery mode that was demoted to an advisory
 * must not replace the standing contract's entry when both come in under the
 * same key — the contract keeps its slot AND its voice, the advisory speaks
 * once beside it.
 */
export function resolveRunControlKey(
  host: Pick<RunControlHost, "activeRunControls">,
  key: string,
  requested: RunControlState,
  published: RunControlState
): string {
  const standing = host.activeRunControls.get(key)?.state;
  const demoted = requested.kind === "recovery-mode" && published.kind !== "recovery-mode";
  return demoted && standing?.kind === "recovery-mode" ? `${key}:advisory` : key;
}
