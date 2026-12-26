/**
 * A harness-authored sentence inside a delivered answer that is not a stop:
 * the answer ended short of what the model meant to say, or the run was
 * cancelled with work still running. Carried as a `note` block so each client
 * reads it in its UI language.
 */
export type HarnessNote =
  { code: "answer_cut_off" } | { code: "shell_tasks_cancelled"; count: number };

/** The values a live stop line was rendered from (numbers, tool names, a stream cause). */
export type HarnessStopArgs = Record<string, string | number>;

/**
 * Language-free code of a harness stop: carried on `turn_ended` and the stored
 * message (`StoreMessage.stopCode`) so the store and clients decide on the
 * code, never on the English stop line.
 */
export type HarnessStopCode =
  | "verification_failing"
  | "deliverable_partial"
  | "project_hook"
  | "max_turns"
  | "stream_recovery_exhausted"
  | "repeated_tool_call"
  | "reasoning_cycle"
  | "empty_responses"
  | "guard_rejections"
  | "tool_failures"
  | "tool_surface_miss"
  // Retired stops — decoded from old transcripts only.
  | "residual_open_work"
  | "unknown_tool"
  | "task_budget";
