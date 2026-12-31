/** The words for why an automation does not start or what its row shows (`agent-runs/diagnostic-text.ts`). */

/** The closed list of diagnostic codes; every catalog language words each one. */
export type AgentDiagnosticCode =
  | "needs_trust"
  | "model_no_endpoint"
  | "model_unreachable"
  | "mcp_not_connected"
  | "script_not_granted"
  | "folder_missing"
  | "folder_unreadable"
  | "agent_busy"
  | "lane_busy"
  | "queue_removed"
  | "check_failed_again"
  | "missed"
  | "start_failed";

/** The one status an agent row shows. */
export type AgentRowStatus =
  | "waiting"
  | "needs_trust"
  | "failed"
  | "paused"
  | "needs_fix"
  | "running"
  | "completed"
  | "cancelled"
  | "idle";

export interface AgentProblemWords {
  /** `{subject}` is the model, server, command or folder the problem is about. */
  text: string;
  /**
   * The sentence without the argument: used without a subject, and as the phone's
   * form where the subject stays on the computer. `{host}` is "Mac" or "PC", for
   * what can only be done there.
   */
  short?: string;
}

export interface AgentDiagnosticWords {
  problems: Readonly<Record<AgentDiagnosticCode, AgentProblemWords>>;
  /** A code this build does not name. */
  unknown: string;
  skippedMissed: string;
  skippedBusy: string;
  /** `{cause}`: the sentences of why the slot was missed. */
  missedBecause: string;
  /** `{detail}`: why the file could not be written. */
  deliveryFailed: string;
  deliveryFailedShort: string;
  status: Readonly<Record<AgentRowStatus, string>>;
}
