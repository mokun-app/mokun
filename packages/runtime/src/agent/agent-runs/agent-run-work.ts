// Whether this process is doing agent-run work: what a shared runtime must not end under.
import { existingAgentRunHub, type RunHubHost } from "./agent-run-hub.js";
import { laneBook } from "./agent-run-lane.js";

/**
 * A start in its preflight, or a run of this process that is going — a script run has no
 * generating chat, only its ledger record. A waiting run is its chat's open question, and a
 * queued one belongs to the turn in front of it: the chats' own status covers both.
 */
export function agentRunWorkUnderway(ctx: RunHubHost): boolean {
  if (laneBook(ctx).starting()) return true;
  const runs = existingAgentRunHub(ctx)?.ledger.active() ?? [];
  return runs.some(
    (run) =>
      run.pid === process.pid &&
      run.status === "running" &&
      !run.queuedItemId &&
      ctx.sessionHost.get(run.sessionId) !== undefined
  );
}
