/**
 * Intervention surface ratchet: the guard registry and the RecoveryMode kinds
 * do not grow unnoticed. A new guard or kind is a deliberate change to the
 * pinned lists below.
 */

import { describe, expect, it } from "vitest";
import { DEFAULT_GUARD_REGISTRY } from "./policy/guard-registry.js";
import { RECOVERY_MODE_CLASSIFICATION } from "./harness-strictness.js";
import { FINAL_TURN_GATES } from "./orchestrator/final-turn-gates.js";
import { AIRLOCK_REJECTION_EVIDENCE } from "./airlock/tool-airlock.js";
import type { InterventionEvidence } from "./policy/types.js";

/** Every guard-registry id. */
const PINNED_GUARD_IDS = [
  "explore_budget",
  "modified_read_loop",
  "path_boundary",
  "permission_gate",
  "pre_tool_use_hook",
  "renderer_owned_write",
  "skill_artifact_scope",
  "skill_deliverable_scope",
  "skill_disallowed_tool",
  "skill_package_scope",
  "stop_hook",
  "tabular_read_redirect",
  "untrusted_content_in_high_risk_action",
  "verify_repeat_cached",
  "verify_thrash_read_first",
  "workspace_create_existing"
] as const;

/** Every RecoveryMode kind. */
const PINNED_RECOVERY_KINDS = [
  "background_wait",
  "chat_continuation",
  "deliverable_fidelity",
  "discovery_craft",
  "explore_exhausted",
  "failure_recovery",
  "greenfield_bootstrap",
  "modified_read",
  "open_work",
  "precision_edit",
  "provider_retry",
  "stream_retry",
  "text_only_plan",
  "tool_cycle",
  "transport_retry",
  "verification_blocked",
  "verify_thrash",
  "write_recovery"
] as const;

describe("intervention surface inventory", () => {
  it("pins guard-registry ids", () => {
    const live = [...DEFAULT_GUARD_REGISTRY.keys()].sort();
    expect(live).toEqual([...PINNED_GUARD_IDS].sort());
  });

  it("pins RecoveryMode kinds", () => {
    expect(Object.keys(RECOVERY_MODE_CLASSIFICATION).sort()).toEqual([...PINNED_RECOVERY_KINDS]);
  });

  it("every intervention declares why it exists", () => {
    for (const row of interventionRows()) {
      expect(row.evidence.note.trim().length, row.key).toBeGreaterThan(0);
    }
  });

  it("no unmeasured intervention reaches a capable serving class", () => {
    const unmeasuredCapable = interventionRows()
      .filter((row) => row.evidence.kind === "unmeasured" && row.reachesCapable)
      .map((row) => row.key);
    expect(unmeasuredCapable).toEqual([]);
  });
});

interface InterventionRow {
  key: string;
  reachesCapable: boolean;
  evidence: InterventionEvidence;
}

/** Guards and gates reach capable models unless fragile_baseline; modes by `armsOnCapable`. */
function interventionRows(): InterventionRow[] {
  return [
    ...[...DEFAULT_GUARD_REGISTRY.values()].map((g) => ({
      key: `guard:${g.id}`,
      reachesCapable: g.strictnessClass !== "fragile_baseline",
      evidence: g.evidence
    })),
    ...FINAL_TURN_GATES.map((g) => ({
      key: `gate:${g.id}`,
      reachesCapable: g.strictnessClass !== "fragile_baseline",
      evidence: g.evidence
    })),
    ...Object.entries(AIRLOCK_REJECTION_EVIDENCE).map(([code, evidence]) => ({
      key: `airlock:${code}`,
      reachesCapable: true,
      evidence
    })),
    ...Object.values(RECOVERY_MODE_CLASSIFICATION).map((m) => ({
      key: `mode:${m.kind}`,
      reachesCapable: m.armsOnCapable,
      evidence: m.evidence
    }))
  ];
}
