/** Where a chat's run stands, for the clients' status line. */
export type GenerationPhase =
  | "idle"
  | "working"
  | "compacting"
  | "waiting_provider"
  | "awaiting_permission"
  | "awaiting_input"
  | "failed"
  | "stopped";
