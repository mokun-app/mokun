// ── Agent run ledger rows ───────────────────────────────────────────────────
// How a `LedgerRun` maps to the columns of the `runs` table.
import type { SQLInputValue } from "node:sqlite";

import type { LedgerRun } from "./agent-run-ledger-doc.js";
import { createHash } from "node:crypto";

type Kind = "text" | "int" | "bool" | "json";

/** `LedgerRun` field → column → how it is stored; `sessionId` is the primary key. */
const RUN_FIELDS: ReadonlyArray<readonly [keyof LedgerRun, string, Kind]> = [
  ["agent", "agent", "text"],
  ["projectRoot", "project_root", "text"],
  ["trigger", "trigger_kind", "text"],
  ["startedAt", "started_at", "int"],
  ["status", "status", "text"],
  ["openedAt", "opened_at", "int"],
  ["archived", "archived", "bool"],
  ["endedAt", "ended_at", "int"],
  ["quiet", "quiet", "bool"],
  ["error", "error", "text"],
  ["deliveryError", "delivery_error", "text"],
  ["notifyMode", "notify_mode", "text"],
  ["scheduledFor", "scheduled_for", "text"],
  ["pid", "pid", "int"],
  ["pidStartedAt", "pid_started_at", "int"],
  ["updatedAt", "updated_at", "int"],
  ["problems", "problems", "json"],
  ["blockedKey", "blocked_key", "text"],
  ["deliveredFile", "delivered_file", "text"],
  ["usedGrants", "used_grants", "json"],
  ["dryRun", "dry_run", "bool"],
  ["wouldDo", "would_do", "json"],
  ["neededGrants", "needed_grants", "json"],
  ["skipCount", "skip_count", "int"],
  ["queuedItemId", "queued_item_id", "text"]
];

const REQUIRED: ReadonlySet<keyof LedgerRun> = new Set([
  "agent",
  "projectRoot",
  "trigger",
  "startedAt",
  "status"
]);

const SQL_TYPE: Record<Kind, string> = {
  text: "TEXT",
  int: "INTEGER",
  bool: "INTEGER",
  json: "TEXT"
};

const RUN_COLUMNS = ["session_id", ...RUN_FIELDS.map(([, column]) => column)];

/** The SELECT list of a run row. */
export const RUN_SELECT = `SELECT ${RUN_COLUMNS.join(", ")} FROM runs`;

export const INSERT_RUN = `INSERT OR REPLACE INTO runs (${RUN_COLUMNS.join(", ")}) VALUES (${RUN_COLUMNS.map(() => "?").join(", ")})`;

function toColumn(kind: Kind, value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null;
  if (kind === "bool") return value ? 1 : 0;
  if (kind === "json") return JSON.stringify(value);
  return value as SQLInputValue;
}

/** Parameters of {@link INSERT_RUN}. */
export function runParams(run: LedgerRun): SQLInputValue[] {
  return [run.sessionId, ...RUN_FIELDS.map(([field, , kind]) => toColumn(kind, run[field]))];
}

/** `SET` clause and parameters that write `patch`'s fields; fields it does not name stay. */
export function patchClause(
  patch: Partial<Omit<LedgerRun, "sessionId">>
): { set: string; params: SQLInputValue[] } | undefined {
  const named = RUN_FIELDS.filter(([field]) => field in patch);
  if (named.length === 0) return undefined;
  return {
    set: named.map(([, column]) => `${column} = ?`).join(", "),
    params: named.map(([field, , kind]) => toColumn(kind, patch[field as keyof typeof patch]))
  };
}

export function rowToRun(row: Record<string, unknown>): LedgerRun {
  const run: Partial<Record<keyof LedgerRun, unknown>> = { sessionId: row.session_id };
  for (const [field, column, kind] of RUN_FIELDS) {
    const value = row[column];
    if (value === null || value === undefined) continue;
    run[field] =
      kind === "bool" ? value === 1 : kind === "json" ? JSON.parse(value as string) : value;
  }
  return run as LedgerRun;
}

/** The column definitions of `runs` after its key. */
export const RUN_COLUMN_DDL = RUN_FIELDS.map(
  ([field, column, kind]) => `${column} ${SQL_TYPE[kind]}${REQUIRED.has(field) ? " NOT NULL" : ""}`
).join(", ");

/** The statuses `isTerminalStatus` calls live; the `runs_live` index covers exactly this predicate. */
export const LIVE = "status IN ('running', 'waiting')";

/** A skipped record is last seen when it last collapsed; any other run when it started. */
export const LAST_SEEN =
  "CASE WHEN status = 'skipped' THEN COALESCE(ended_at, started_at) ELSE started_at END";

export type RunPatch = Partial<Omit<LedgerRun, "sessionId">>;

/**
 * Id of a record that has no chat. It is unique per project without naming the
 * project's folder: run ids go to every client, the paired phone included.
 */
export function recordId(
  kind: "skipped" | "blocked",
  projectRoot: string,
  agent: string,
  occurrence: string | number
): string {
  const project = createHash("sha256").update(projectRoot).digest("hex").slice(0, 12);
  return `${kind}:${project}:${agent}:${occurrence}`;
}
