export type TurnPhase =
  | "idle"
  | "submit"
  | "assembling"
  | "streaming"
  | "interpreting"
  | "policy"
  | "executing"
  | "recording"
  | "verifying"
  | "awaiting_permission"
  | "awaiting_input"
  | "completing"
  | "completed"
  | "cancelled"
  | "failed"
  | "blocked";

export type PrefixTurnClass = "normal" | "CONFIG-SWITCH" | "HISTORY-REWRITE" | "KALT";
