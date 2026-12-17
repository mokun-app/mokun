/**
 * RecoveryMode classification table for the strictness owner
 * (`harness-strictness.ts` re-exports it): which recovery modes are a
 * fragile-local contract and which arm for every serving class.
 */

import type { RecoveryModeKind } from "./orchestrator/recovery-mode.js";
import type { StrictnessClass } from "./harness-strictness.js";
import type { InterventionEvidence } from "./policy/types.js";

export interface RecoveryModeClassification {
  kind: RecoveryModeKind;
  strictnessClass: StrictnessClass;
  evidence: InterventionEvidence;
  /** When false on capable/hosted, arming should prefer steer-only or skip. */
  armsOnCapable: boolean;
}

/** Classification catalog for RecoveryModeKind (inventory-tested). */
export const RECOVERY_MODE_CLASSIFICATION: Readonly<
  Record<RecoveryModeKind, RecoveryModeClassification>
> = {
  explore_exhausted: {
    kind: "explore_exhausted",
    strictnessClass: "fragile_baseline",
    evidence: { kind: "unmeasured", note: "Same guess as explore_budget; no eval isolates it." },
    armsOnCapable: false
  },
  discovery_craft: {
    kind: "discovery_craft",
    strictnessClass: "evidence_gated",
    evidence: { kind: "unmeasured", note: "Craft advice during discovery; no eval isolates it." },
    armsOnCapable: false
  },
  modified_read: {
    kind: "modified_read",
    strictnessClass: "fragile_baseline",
    evidence: {
      kind: "unmeasured",
      note: "Same guess as modified_read_loop; no eval isolates it."
    },
    armsOnCapable: false
  },
  tool_cycle: {
    kind: "tool_cycle",
    strictnessClass: "universal",
    evidence: {
      kind: "incident",
      note: "Identical calls repeating without progress burn the budget."
    },
    armsOnCapable: true
  },
  stream_retry: {
    kind: "stream_retry",
    strictnessClass: "universal",
    evidence: { kind: "incident", note: "A cut stream needs a clean retry instruction." },
    armsOnCapable: true
  },
  chat_continuation: {
    kind: "chat_continuation",
    strictnessClass: "universal",
    evidence: {
      kind: "incident",
      note: "A chat answer cut at the token limit has to continue where it stopped."
    },
    armsOnCapable: true
  },
  precision_edit: {
    kind: "precision_edit",
    strictnessClass: "fragile_baseline",
    evidence: {
      kind: "incident",
      note: "Follows a missed edit needle."
    },
    armsOnCapable: false
  },
  write_recovery: {
    kind: "write_recovery",
    strictnessClass: "fragile_baseline",
    evidence: {
      kind: "incident",
      note: "A write cut or refused mid-way needs one named way to finish it."
    },
    armsOnCapable: false
  },
  text_only_plan: {
    kind: "text_only_plan",
    strictnessClass: "fragile_baseline",
    evidence: {
      kind: "unmeasured",
      note: "Narrated plans without a call; the gate did not fire in the ablation run."
    },
    armsOnCapable: false
  },
  failure_recovery: {
    kind: "failure_recovery",
    strictnessClass: "universal",
    evidence: {
      kind: "incident",
      note: "A failing tool result needs a named next step, not a repeat."
    },
    armsOnCapable: true
  },
  provider_retry: {
    kind: "provider_retry",
    strictnessClass: "universal",
    evidence: { kind: "incident", note: "Provider errors need a bounded retry voice." },
    armsOnCapable: true
  },
  transport_retry: {
    kind: "transport_retry",
    strictnessClass: "universal",
    evidence: { kind: "incident", note: "Transport drops need a bounded retry voice." },
    armsOnCapable: true
  },
  open_work: {
    kind: "open_work",
    strictnessClass: "evidence_gated",
    evidence: {
      kind: "contract",
      note: "The model's own open todo items are a declared obligation."
    },
    armsOnCapable: true
  },
  deliverable_fidelity: {
    kind: "deliverable_fidelity",
    strictnessClass: "evidence_gated",
    evidence: {
      kind: "safety",
      note: "A deliverable must not silently drop what the user asked for."
    },
    armsOnCapable: true
  },
  verification_blocked: {
    kind: "verification_blocked",
    strictnessClass: "evidence_gated",
    evidence: {
      kind: "contract",
      note: "Carries the reason a held Done (user Stop hook, failing affected tests) shows the model."
    },
    armsOnCapable: true
  },
  verify_thrash: {
    kind: "verify_thrash",
    strictnessClass: "evidence_gated",
    evidence: {
      kind: "unmeasured",
      note: "Reading the source after repeated verify failures is a workflow preference; no eval measured it."
    },
    armsOnCapable: false
  },
  greenfield_bootstrap: {
    kind: "greenfield_bootstrap",
    strictnessClass: "evidence_gated",
    evidence: {
      kind: "unmeasured",
      note: "Bootstrap steering on an empty folder; no eval isolates it."
    },
    armsOnCapable: false
  },
  background_wait: {
    kind: "background_wait",
    strictnessClass: "universal",
    evidence: {
      kind: "incident",
      note: "An answer given while this run's own background task is still in flight is blind."
    },
    armsOnCapable: true
  }
};
