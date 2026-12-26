export type GuardTier = "steer" | "recoverable_block" | "await_authorization" | "deny";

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
  reason: "unverifiable_remedy";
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

/**
 * Every harness-originated system message names its channel.
 * - "history": durable, append-only, canary-free notice recorded in history.
 * - "steering": ephemeral guidance for future turns — MUST reference a
 *   registered run-control key; served via the tail, never appended to history.
 * Free-floating steering prose is unrepresentable: the steering variant
 * without a controlKey does not compile.
 */
export type HarnessMessageChannel =
  { channel: "history" } | { channel: "steering"; controlKey: string };
