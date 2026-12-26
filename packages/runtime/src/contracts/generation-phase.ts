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

/** What a client shows: also that Mokun's own engine is not ready for the chat's model yet. */
export type ShownGenerationPhase = GenerationPhase | "loading_model" | "waiting_for_model";
