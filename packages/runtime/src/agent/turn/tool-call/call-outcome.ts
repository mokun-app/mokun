/**
 * What answered one tool call, as the harness knows it from who wrote the
 * result and what that producer declared. Never read from the result text.
 */

import type { HandlerRefusalProbe } from "../../../utils/tool-call-context.js";

/**
 * - `ran`: the handler answered for itself.
 * - `previewed`: a middleware answered in the tool's place and declared a
 *   preview (`reportSimulatedResult`): a success for every budget, and nothing
 *   happened on disk.
 * - `refused`: the call was refused before it could run.
 */
export type CallOutcome = "ran" | "previewed" | "refused";

/**
 * `probe` must be in scope around the whole middleware chain. A preview declared
 * by a call nested inside a handler that ran does not make the outer call one.
 */
export function classifyCallOutcome(handlerRan: boolean, probe: HandlerRefusalProbe): CallOutcome {
  if (!handlerRan) return probe.simulated ? "previewed" : "refused";
  return probe.refused ? "refused" : "ran";
}
