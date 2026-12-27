// ── Run facts in the agents status ──────────────────────────────────────────
// What the ledger says that the definition files do not: the latest occurrence
// of an agent that did not run, and the runs that just ended (for the
// notification a client posts). Verdicts come from the runtime's run policy.
import { didNotRunOf, type DidNotRun } from "./due-policy.js";
import { isNewsTrigger, isUnreadRun, runNotifies } from "./run-policy.js";
import type { AgentRunEndWire } from "./agent-run-wire.js";

import type { LedgerRun } from "./agent-run-ledger-doc.js";

/** @provenance cap Settled runs one status carries; it rides every state snapshot. */
const MAX_RECENT_ENDS = 16;

/** The time a record last mattered: a collapsed skip counts at its latest, a run at its start. */
const seenAt = (run: LedgerRun): number => run.endedAt ?? run.startedAt;

/** A run the user would call "the last run": not a dry run, a test or an occurrence that never ran. */
export function isRealRun(run: LedgerRun): boolean {
  return (
    run.status !== "skipped" && run.status !== "blocked" && run.trigger !== "test" && !run.dryRun
  );
}

/** The newest occurrence of one agent that did not run, unless a real run started after it. */
export function latestDidNotRun(runs: readonly LedgerRun[]): DidNotRun | undefined {
  const lastStart = Math.max(0, ...runs.filter(isRealRun).map((run) => run.startedAt));
  let best: { run: LedgerRun; seen: number } | undefined;
  for (const run of runs) {
    const seen = seenAt(run);
    if (run.status !== "skipped" && run.status !== "blocked") continue;
    if (seen <= lastStart || (best && seen <= best.seen)) continue;
    if (didNotRunOf(run)) best = { run, seen };
  }
  return best ? didNotRunOf(best.run) : undefined;
}

/** `<run root>\n<agent>` → its runs, for facts that read a whole agent's history. */
export function runsByAgent(runs: readonly LedgerRun[]): Map<string, LedgerRun[]> {
  const out = new Map<string, LedgerRun[]>();
  for (const run of runs) {
    const key = `${run.projectRoot}\n${run.agent}`;
    out.set(key, [...(out.get(key) ?? []), run]);
  }
  return out;
}

/**
 * The runs the user has not seen. A blocked run has no chat to open, so it
 * counts until its agent runs again.
 */
export function unreadRuns(runs: readonly LedgerRun[]): LedgerRun[] {
  const ranAt = new Map<string, number>();
  for (const run of runs) {
    if (run.status === "blocked" || run.status === "skipped") continue;
    const key = `${run.projectRoot}\n${run.agent}`;
    ranAt.set(key, Math.max(run.startedAt, ranAt.get(key) ?? 0));
  }
  return runs.filter(
    (run) =>
      isUnreadRun(run) &&
      (run.status !== "blocked" ||
        (ranAt.get(`${run.projectRoot}\n${run.agent}`) ?? 0) < run.startedAt)
  );
}

/** The latest settled unattended runs, newest first. */
export function recentEnds(
  runs: readonly LedgerRun[],
  describe: (run: LedgerRun) => { title: string; projectId: string }
): AgentRunEndWire[] {
  return runs
    .filter(
      (run): run is LedgerRun & { status: AgentRunEndWire["status"]; endedAt: number } =>
        isNewsTrigger(run.trigger) &&
        (run.status === "completed" || run.status === "failed" || run.status === "blocked") &&
        run.endedAt !== undefined
    )
    .sort((a, b) => b.endedAt - a.endedAt)
    .slice(0, MAX_RECENT_ENDS)
    .map((run) => ({
      sessionId: run.sessionId,
      agent: run.agent,
      ...describe(run),
      status: run.status,
      endedAt: run.endedAt,
      notifies: runNotifies(run)
    }));
}
