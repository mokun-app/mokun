import type { RecoveryEvent } from "./orchestrator/recovery-engine.js";
import type { GuardDecision } from "./policy/types.js";
import type { ToolOutcomePresentation } from "./airlock/types.js";
import { phrase, renderBasePhrase } from "./presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "./presentation/types.js";

/** Session-scoped harness counters for the GUI Reliability page. */
export interface HarnessObservabilitySnapshot {
  normalizations: number;
  fidelityWarnings: number;
  verdictsAllow: number;
  verdictsSteer: number;
  verdictsRecoverableBlock: number;
  verdictsDeny: number;
  demotions: number;
  rollbacks: number;
  recoveryEvents: number;
  evidenceRecords: number;
}

export function emptyHarnessObservability(): HarnessObservabilitySnapshot {
  return {
    normalizations: 0,
    fidelityWarnings: 0,
    verdictsAllow: 0,
    verdictsSteer: 0,
    verdictsRecoverableBlock: 0,
    verdictsDeny: 0,
    demotions: 0,
    rollbacks: 0,
    recoveryEvents: 0,
    evidenceRecords: 0
  };
}

export interface HarnessObservabilityUpdate {
  observability: HarnessObservabilitySnapshot;
  /** Set only when demotion/rollback occurred (inline notice). */
  inlineNotice?: string;
  /** Display-catalog phrase behind `inlineNotice`. */
  inlineNoticePhrase?: DisplayPhrase;
}

/** An update with an inline notice rendered from its catalog phrase. */
function withNotice(
  observability: HarnessObservabilitySnapshot,
  notice: DisplayPhrase | undefined
): HarnessObservabilityUpdate {
  return notice
    ? { observability, inlineNotice: renderBasePhrase(notice), inlineNoticePhrase: notice }
    : { observability };
}

export function applyRecoveryToObservability(
  current: HarnessObservabilitySnapshot,
  event: RecoveryEvent
): HarnessObservabilityUpdate {
  const next = { ...current, recoveryEvents: current.recoveryEvents + 1 };
  let notice: DisplayPhrase | undefined;
  if (event.kind === "rollback") {
    next.rollbacks += 1;
    notice = phrase("harness.rolled_back", { subject: event.subject, cause: event.cause });
  } else if (event.kind === "fidelity_nudge") {
    next.fidelityWarnings += 1;
  }
  return withNotice(next, notice);
}

export function applyPolicyDecisionToObservability(
  current: HarnessObservabilitySnapshot,
  decision: GuardDecision
): HarnessObservabilityUpdate {
  const next = { ...current };
  switch (decision.verdict.kind) {
    case "pass":
      next.verdictsAllow += 1;
      break;
    case "steer":
    case "nudge":
      next.verdictsSteer += 1;
      break;
    case "recoverable_block":
      next.verdictsRecoverableBlock += 1;
      break;
    case "deny":
    case "await_authorization":
      next.verdictsDeny += 1;
      break;
  }
  let notice: DisplayPhrase | undefined;
  if (decision.incident?.reason === "repeated_recoverable_block") {
    next.demotions += 1;
    notice = phrase("harness.relaxed_guard", {
      guard: decision.guardId,
      subject: decision.subject
    });
  } else if (decision.incident?.reason === "unverifiable_remedy") {
    next.demotions += 1;
    notice = phrase("harness.demoted_block", { guard: decision.guardId });
  }
  return withNotice(next, notice);
}

export function applyToolOutcomeToObservability(
  current: HarnessObservabilitySnapshot,
  outcome: ToolOutcomePresentation | undefined
): HarnessObservabilitySnapshot {
  if (!outcome) return current;
  const next = { ...current };
  const norms = outcome.fidelity?.normalizations?.length ?? 0;
  if (norms > 0) next.normalizations += norms;
  if (outcome.status === "ok_partial" || (outcome.fidelity?.dropped?.length ?? 0) > 0) {
    next.fidelityWarnings += 1;
  }
  return next;
}

export function bumpEvidenceRecord(
  current: HarnessObservabilitySnapshot
): HarnessObservabilitySnapshot {
  return { ...current, evidenceRecords: current.evidenceRecords + 1 };
}
