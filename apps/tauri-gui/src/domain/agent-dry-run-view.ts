/**
 * What the dry-run panel shows and does with a run's record
 * (`AgentRunView.wouldDo` / `neededGrants`, decoded by `agent-dry-run.ts`).
 * The runtime decides what a dry run would have done and which rules cover it;
 * the client only picks the run to show and merges the rules as unsaved edits.
 */

import type { AgentRunView, AgentWaitingView } from "./agents.js";

/** A dry run still going (or waiting for an approval in its chat). */
export function dryRunPending(run: AgentRunView | undefined): boolean {
  return run !== undefined && (run.status === "running" || run.status === "waiting");
}

/** The newest dry run of a newest-first run list; the run with `sessionId` when that one is named. */
export function dryRunOf(
  runs: readonly AgentRunView[],
  sessionId?: string | null
): AgentRunView | undefined {
  return runs.find((run) => (sessionId ? run.sessionId === sessionId : run.dryRun === true));
}

/** The dry run's open question about a tool: the waiting entry of its session that carries one. */
export function dryRunQuestion(
  waiting: readonly AgentWaitingView[],
  sessionId: string | null
): AgentWaitingView | undefined {
  return sessionId === null
    ? undefined
    : waiting.find((entry) => entry.sessionId === sessionId && entry.dryRun !== undefined);
}

/** The rules a dry run needed that `grants` do not have yet. */
export function missingGrants(
  run: Pick<AgentRunView, "neededGrants"> | undefined,
  grants: readonly string[]
): string[] {
  const have = new Set(grants);
  return (run?.neededGrants ?? []).filter((rule) => !have.has(rule));
}
