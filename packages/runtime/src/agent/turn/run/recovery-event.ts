export type RecoveryKind =
  | "provider_retry"
  | "compaction"
  | "thinking_fallback"
  | "response_repair"
  | "loop_recovery"
  | "tool_refresh"
  | "verify_nudge"
  | "fidelity_nudge"
  | "rollback";

/**
 * A scope only exists here if something actually resets it.
 *
 * A `"turn"` scope would never be cleared — not by a turn boundary, and not by
 * `reset("submit", …)`, which only deletes entries whose scope is literally
 * `"submit"` — so a budget declared per turn would be a session-wide cap that
 * silently runs out. Leaving it out of the union makes the mistake a compile
 * error instead of a slow leak: adding a per-turn scope means adding its reset
 * in the same change.
 */
export type RecoveryScope = "submit" | "session";

export interface RecoveryEvent {
  kind: RecoveryKind;
  subject: string;
  causeCode: string;
  budgetKey: string;
  scopeId: string;
  attempt: number;
  cause: string;
  remedy: string;
  scope: RecoveryScope;
  allowed: boolean;
  limit: number;
  /** A counter, not an incident: published only when the budget denies. */
  countOnly?: true;
}
