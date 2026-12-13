/**
 * Post-loop terminal classification.
 *
 * A graceful soft-stop (`runBlocked`) must win over a late abort: the airlock
 * already emitted `turn_ended` and the run is blocked, not cancelled.
 */

export type PostLoopTraceOutcome = "blocked" | "cancelled" | "completed";

export function resolvePostLoopTraceOutcome(input: {
  runBlocked: boolean;
  aborted: boolean;
}): PostLoopTraceOutcome {
  if (input.runBlocked) return "blocked";
  if (input.aborted) return "cancelled";
  return "completed";
}

/** Finally-block: late abort must not overwrite a graceful blocked outcome. */
export function shouldOverrideTraceWithCancel(input: {
  aborted: boolean;
  traceOutcome: string;
}): boolean {
  return input.aborted && input.traceOutcome !== "failed" && input.traceOutcome !== "blocked";
}
