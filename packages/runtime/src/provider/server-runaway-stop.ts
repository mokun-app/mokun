/**
 * A server-side runaway cut. Splash's RunawayGuard
 * ends a degenerate generation — a tool call past its byte cap, or one that
 * keeps repeating a token window — with `finish_reason: "length"` and
 * `stop_reason: "runaway: <reason>"` on the finishing choice of a Chat
 * Completions response, streamed or not; `usage` counts the tokens up to the
 * cut. A "length" finish without the marker is the output limit.
 *
 * vLLM's own `stop_reason` (the stop string or token id that matched) comes
 * with finish_reason "stop", so it is never read as a runaway.
 */

const RUNAWAY_STOP_PREFIX = "runaway:";

/** The server's runaway reason on a finishing choice, or undefined. */
export function serverRunawayReason(
  choice: { finish_reason?: string | null; stop_reason?: unknown } | undefined
): string | undefined {
  if (choice?.finish_reason !== "length") return undefined;
  const stop = choice.stop_reason;
  if (typeof stop !== "string" || !stop.startsWith(RUNAWAY_STOP_PREFIX)) return undefined;
  return stop.slice(RUNAWAY_STOP_PREFIX.length).trim() || "runaway";
}
