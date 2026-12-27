/**
 * What waits to start: a schedule slot or a batch of files that fired and has
 * not started yet (`agentsStatus.agents[].pending`), with the runtime's reason
 * for the last failed attempt and the time of the next one. Decoded tolerantly.
 */

import type { AgentsStatusView, AgentView } from "./agents.js";
import { isRecord } from "./is-record.js";

/** A trigger that fired and has not started yet. */
export interface AgentPendingView {
  kind: "schedule" | "folder";
  /** ISO time the occurrence became due. */
  dueSince: string;
  scheduledFor?: string;
  /** Files waiting together (folder entries). */
  fileCount?: number;
  attempts: number;
  /** ISO time of the next automatic attempt. */
  nextAttemptAt: string;
  /** Why the last attempt did not start, in the runtime's words; absent before the first. */
  reasonText?: string;
}

const present = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

const parses = (value: string): boolean => !Number.isNaN(Date.parse(value));

/** The `pending` list of a status entry; an entry that cannot be shown is dropped, not the list. */
export function readPending(value: unknown): AgentPendingView[] {
  return (Array.isArray(value) ? value : []).flatMap((entry): AgentPendingView[] => {
    if (!isRecord(entry)) return [];
    const dueSince = present(entry.dueSince);
    const nextAttemptAt = present(entry.nextAttemptAt);
    const kind = entry.kind === "schedule" || entry.kind === "folder" ? entry.kind : null;
    if (!kind || !dueSince || !nextAttemptAt || !parses(dueSince) || !parses(nextAttemptAt)) {
      return [];
    }
    const scheduledFor = present(entry.scheduledFor);
    const reasonText = present(entry.reasonText);
    const attempts =
      typeof entry.attempts === "number" ? Math.max(0, Math.floor(entry.attempts)) : 0;
    return [
      {
        kind,
        dueSince,
        nextAttemptAt,
        attempts,
        ...(scheduledFor ? { scheduledFor } : {}),
        ...(typeof entry.fileCount === "number" && entry.fileCount > 0
          ? { fileCount: Math.floor(entry.fileCount) }
          : {}),
        ...(reasonText ? { reasonText } : {})
      }
    ];
  });
}

/** What waits to start for `agent`: the listing row's own fact, else the status entry of the same handle and project. */
export function pendingOf(
  status: Pick<AgentsStatusView, "agents">,
  agent: Pick<AgentView, "name" | "projectId" | "pending">
): AgentPendingView[] {
  if (agent.pending) return agent.pending;
  const entry = status.agents.find(
    (candidate) =>
      candidate.name === agent.name &&
      (candidate.projectId === "" || !agent.projectId || candidate.projectId === agent.projectId)
  );
  return entry?.pending ?? [];
}
