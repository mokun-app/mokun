/**
 * The sub-agents one orchestrator keeps: finding one by id or name, handing a
 * report over exactly once, and what is still running or unseen.
 */

import {
  plain,
  type SubAgentBackgroundReport,
  type SubAgentCallResult
} from "./sub-agent-run-report.js";
import type { SubAgentEntry } from "./sub-agent-run-lifecycle.js";
import { headedByWorst, worstOutcome } from "./sub-agent-partial.js";

export type SubAgentEntries = Map<string, SubAgentEntry>;

const MAX_KEPT_SESSIONS = 16; // @provenance cap

/** Keep the newest sessions; drop the oldest idle one past the cap. */
export function rememberEntry(entries: SubAgentEntries, id: string, entry: SubAgentEntry): void {
  entries.set(id, entry);
  if (entries.size <= MAX_KEPT_SESSIONS) return;
  for (const [oldId, old] of entries) {
    if (old.running === null && old.resultSeen) {
      entries.delete(oldId);
      return;
    }
  }
}

export function lookupEntry(entries: SubAgentEntries, idOrName: string): SubAgentEntry | null {
  const key = idOrName.trim();
  const direct = entries.get(key);
  if (direct) return direct;
  const lower = key.toLowerCase();
  for (const entry of entries.values()) {
    if (entry.session.state.name.toLowerCase() === lower) return entry;
  }
  return null;
}

/** Hand `lastResult` over once; a second consumer gets a pointer, not a re-booking. */
export function claimResult(entry: SubAgentEntry): SubAgentCallResult {
  const { name, id } = entry.session.state;
  if (!entry.lastResult) return plain(`Sub-agent ${name} (${id}) has no report yet.`);
  if (entry.resultSeen) {
    return plain(`Sub-agent ${name} (${id}) already reported to you; see its earlier result.`);
  }
  entry.resultSeen = true;
  return entry.lastResult;
}

/**
 * `wait` returns as soon as ONE target finished, with every report that is
 * ready by then, and names the agents still running — the main agent reads
 * early reports while the slow one works, and waits again when it needs it.
 */
export async function waitForFirstReports(targets: SubAgentEntry[]): Promise<SubAgentCallResult> {
  const running = targets.filter((entry) => entry.running !== null);
  const anyReady = targets.some((entry) => entry.running === null);
  if (!anyReady && running.length > 0) {
    await Promise.race(running.flatMap((entry) => (entry.running ? [entry.running] : [])));
  }
  const ready = targets.filter((entry) => entry.running === null);
  const results = ready.map((entry) => claimResult(entry));
  const stillRunning = targets.filter((entry) => entry.running !== null);
  const pending =
    stillRunning.length > 0
      ? `Still running: ${stillRunning
          .map(({ session }) => `${session.state.name} (${session.state.id})`)
          .join(", ")} — call subagent_task with action="wait" again for their reports.`
      : "";
  const reports = results.filter((r) => r.isReport);
  const parts = [...results.map((r) => r.output), ...(pending ? [pending] : [])];
  if (reports.length === 0) return plain(parts.join("\n"));
  const outcome = worstOutcome(reports.map((r) => r.outcome));
  return {
    output: headedByWorst(parts.join("\n\n---\n\n"), results[0]?.outcome, outcome),
    isReport: true,
    outcome,
    filesWritten: reports.flatMap((r) => r.filesWritten),
    filesPreviewed: reports.flatMap((r) => r.filesPreviewed ?? []),
    projectOnly: reports.every((r) => r.projectOnly === true)
  };
}

/** Background agents still running, or finished with a report the parent has not seen. */
export function pendingBackgroundEntries(
  entries: SubAgentEntries
): Array<{ id: string; name: string; status: string }> {
  return [...entries.values()]
    .filter((entry) => entry.background && (entry.running !== null || !entry.resultSeen))
    .map((entry) => ({
      id: entry.session.state.id,
      name: entry.session.state.name,
      status: entry.running !== null ? "running" : "finished"
    }));
}

/** Finished background runs the parent has not seen; marks them seen. */
export function takeBackgroundReports(entries: SubAgentEntries): SubAgentBackgroundReport[] {
  const reports: SubAgentBackgroundReport[] = [];
  for (const entry of entries.values()) {
    if (!entry.background || entry.running !== null || entry.resultSeen || !entry.lastResult)
      continue;
    entry.resultSeen = true;
    reports.push({
      agentId: entry.session.state.id,
      name: entry.session.state.name,
      report: entry.lastResult.output,
      outcome: worstOutcome([entry.lastResult.outcome]),
      filesWritten: entry.lastResult.filesWritten,
      projectOnly: entry.lastResult.projectOnly === true
    });
  }
  return reports;
}
