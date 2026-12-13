export type GuardTier = "steer" | "nudge" | "recoverable_block" | "await_authorization" | "deny";

/** How a guard adapts to serving class (see harness-strictness.ts). */
export type StrictnessClass = "universal" | "evidence_gated" | "fragile_baseline";

/**
 * Why an intervention exists. `unmeasured` rows must not apply to capable
 * serving classes (intervention-surface.inventory.test.ts).
 */
export interface InterventionEvidence {
  kind: "safety" | "contract" | "measured" | "incident" | "unmeasured";
  note: string;
}

export interface GuardRemedy {
  description: string;
  verifiable: () => boolean;
}

export interface PermissionRequest {
  reason: string;
  risk?: "low" | "medium" | "high";
}

export type GuardVerdict =
  | { kind: "pass" }
  | { kind: "steer"; note: string }
  | { kind: "nudge"; systemNote: string }
  | { kind: "recoverable_block"; reason: string; remedy: GuardRemedy }
  | { kind: "await_authorization"; request: PermissionRequest }
  | { kind: "deny"; reason: string };

export interface GuardDefinition {
  id: string;
  tier: GuardTier;
  description: string;
  strictnessClass: StrictnessClass;
  evidence: InterventionEvidence;
  /**
   * When true, recoverable_block stays a hard block on repeat for the same
   * subject instead of taking the normal repeat-demotion path. The central
   * policy engine may grant one exit-lane guidance occurrence only for
   * non-security sticky guards; universal security guards never use it.
   */
  stickyRecoverable?: boolean;
  /**
   * Heuristic interception (AGENTS.md "default is act; interrupt on evidence"):
   * budget/loop/bootstrap steers whose trigger is a guess about the model's
   * strategy, not a safety fact. Their effective tier is capped at `steer` for
   * every serving class — no steer-ladder escalation, no block — so running out
   * of patience accepts the turn instead of refusing it.
   */
  failOpen?: boolean;
  /** Set only on the stand-in `getGuardDefinition` returns for an unknown id outside dev/test: it never intervenes. */
  unregistered?: true;
}

export interface GuardIncident {
  guardId: string;
  subject: string;
  /**
   * `sticky_exit_lane_granted`: a sticky recoverable block repeated so often
   * that the model demonstrably had no legal move; the block stays armed, but
   * ONE occurrence was let through as guidance.
   */
  reason: "unverifiable_remedy" | "repeated_recoverable_block" | "sticky_exit_lane_granted";
  at: number;
}

export interface GuardDecision {
  guardId: string;
  subject: string;
  configuredTier: GuardTier;
  /** Tier after strictness resolution; omitted when guard did not fire (`pass`). */
  effectiveTier?: GuardTier;
  verdict: GuardVerdict;
  incident?: GuardIncident;
}
