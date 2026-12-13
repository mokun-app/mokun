import type { TaskHarnessContext } from "../greenfield-task-detection.js";
import {
  isRecoveryModeEvidenceLive,
  RECOVERY_MODE_CLASSIFICATION,
  shouldArmRecoveryMode
} from "../harness-strictness.js";
import { resolveRecoveryArmPrecedence, type RecoveryModeState } from "./recovery-mode.js";

export type ArmRecoveryOutcome = "armed" | "steered" | "skipped";

export interface ArmRecoveryResult {
  outcome: ArmRecoveryOutcome;
  reason: string;
  servingClass: TaskHarnessContext["servingClass"];
  kind: RecoveryModeState["kind"];
  /** Requested mode — callers emit this as a structured control when steered. */
  mode: RecoveryModeState;
}

/** Disk / submit facts the evidence-gated recovery rows are checked against. */
export interface RecoveryArmEvidence {
  greenfieldMode: boolean;
  scaffoldEstablished: boolean;
  occupancy: TaskHarnessContext["occupancy"];
  actClass: TaskHarnessContext["actClass"];
}

/**
 * Exit-by-evidence: an `evidence_gated` mode is armed only while its evidence is
 * live, so it is resolved the moment that evidence is gone. This is the exit of
 * `greenfield_bootstrap` for every legal scaffold path (catalog tool, or
 * hand-written manifests + a successful toolchain install both set
 * `scaffoldEstablished`); before, only the catalog tool cleared it and a hand
 * scaffold left it standing — silencing every other recovery for the submit.
 */
export function isRecoveryModeResolvedByEvidence(
  mode: RecoveryModeState,
  evidence: RecoveryArmEvidence
): boolean {
  return (
    RECOVERY_MODE_CLASSIFICATION[mode.kind].strictnessClass === "evidence_gated" &&
    !isRecoveryModeEvidenceLive(mode, evidence)
  );
}

/**
 * Pure arming verdict for `LoopTurnContext.armRecoveryMode`. Consults
 * `RECOVERY_MODE_CLASSIFICATION` / `shouldArmRecoveryMode` so capable/hosted
 * cannot receive sticky fragile crutches, then evidence liveness, then
 * precedence against the currently active mode. The caller owns the write.
 */
export function decideRecoveryArm(input: {
  active: RecoveryModeState | null;
  mode: RecoveryModeState;
  servingClass: TaskHarnessContext["servingClass"];
  evidence: RecoveryArmEvidence;
}): ArmRecoveryResult {
  const { active, mode, servingClass } = input;
  const base = { servingClass, kind: mode.kind, mode };
  const row = RECOVERY_MODE_CLASSIFICATION[mode.kind];
  if (!shouldArmRecoveryMode(mode.kind, servingClass)) {
    return { outcome: "steered", reason: "armsOnCapable_false", ...base };
  }
  if (
    row.strictnessClass === "evidence_gated" &&
    !isRecoveryModeEvidenceLive(mode, input.evidence)
  ) {
    return { outcome: "skipped", reason: "evidence_not_live", ...base };
  }
  const precedence = resolveRecoveryArmPrecedence(active, mode.kind);
  if (precedence !== "replace") {
    return { outcome: "skipped", reason: precedence, ...base };
  }
  return { outcome: "armed", reason: row.strictnessClass, ...base };
}
