// ── Pending triggers in the agents status ───────────────────────────────────
// What the ledger holds as due (a slot or files that have not started yet),
// as the wire shows it per agent: "due since 08:00, waiting for the model,
// next attempt 08:07".
import type { AgentPendingWire } from "./agent-run-wire.js";

import type { AgentRunLedger } from "./agent-run-ledger.js";
import type { DueOccurrence } from "./agent-run-ledger-due.js";

const iso = (ms: number) => new Date(ms).toISOString();

/** One entry per due slot or pull request; the files of one folder trigger are one entry. */
export function pendingWire(rows: readonly DueOccurrence[]): AgentPendingWire[] {
  const out: AgentPendingWire[] = [];
  const folders = new Map<string, DueOccurrence[]>();
  for (const row of rows) {
    if (row.kind === "folder") {
      folders.set(row.triggerKey, [...(folders.get(row.triggerKey) ?? []), row]);
    } else {
      out.push({
        dueSince: iso(row.dueAt),
        ...(row.kind === "pull_request"
          ? { kind: row.kind, pullRequest: Number(row.target) }
          : { kind: "schedule" as const, scheduledFor: row.target }),
        attempts: row.attempts,
        nextAttemptAt: iso(row.nextAttemptAt),
        ...(row.lastReason ? { reason: row.lastReason } : {})
      });
    }
  }
  for (const files of folders.values()) {
    const latest = files.reduce((a, b) => (b.attempts > a.attempts ? b : a));
    out.push({
      kind: "folder",
      dueSince: iso(Math.min(...files.map((f) => f.dueAt))),
      fileCount: files.length,
      attempts: latest.attempts,
      nextAttemptAt: iso(Math.min(...files.map((f) => f.nextAttemptAt))),
      ...(latest.lastReason ? { reason: latest.lastReason } : {})
    });
  }
  return out.sort((a, b) => a.dueSince.localeCompare(b.dueSince));
}

/** `<run root>\n<agent>` → its pending entries. */
export function pendingByAgent(
  ledger: Pick<AgentRunLedger, "dueOccurrences">
): Map<string, AgentPendingWire[]> {
  const rows = new Map<string, DueOccurrence[]>();
  for (const row of ledger.dueOccurrences()) {
    const key = `${row.projectRoot}\n${row.agent}`;
    rows.set(key, [...(rows.get(key) ?? []), row]);
  }
  return new Map([...rows].map(([key, list]) => [key, pendingWire(list)]));
}
