/** The row status the runtime ranks for an agent (`listAgents`); the client never ranks its facts. */

const ROW_STATUSES = [
  "waiting",
  "needs_trust",
  "failed",
  "paused",
  "needs_fix",
  "running",
  "completed",
  "cancelled",
  "idle"
] as const;

export type AgentRowStatus = (typeof ROW_STATUSES)[number];

/** A status this client does not know has no tone of its own: it reads neutrally. */
export function readRowStatus(value: unknown): AgentRowStatus {
  return ROW_STATUSES.find((status) => status === value) ?? "idle";
}
