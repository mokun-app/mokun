/**
 * Session row codecs — split/assemble between the persisted `SessionData`
 * shape and the database's list columns + `record_json`. The split is
 * field-agnostic: anything not a list column travels in `record_json`, so a
 * new `SessionData` field round-trips without a schema change.
 */
import { activityKeys } from "./session-data-shape.js";
import { readSessionRunOriginColumns } from "./session-run-origin.js";
import type { SessionRow } from "./session-db.js";
import type { SessionData } from "./session-store.js";

/** `SessionData` fields the sidebar reads — columns, not record JSON. */
const LIST_COLUMN_FIELDS = [
  "id",
  "title",
  "workspaceRoot",
  "projectName",
  "repoRoot",
  "worktreePath",
  "gitBranch",
  "createdAt",
  "updatedAt",
  "archivedAt",
  "pinnedAt",
  "origin",
  "openedAt",
  "importedFrom",
  "headless"
] as const;

export interface SplitSessionRecord {
  id: string;
  title: string | null;
  workspaceRoot: string | null;
  projectName: string | null;
  repoRoot: string | null;
  worktreePath: string | null;
  gitBranch: string | null;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  pinnedAt: number | null;
  originJson: string | null;
  openedAt: string | null;
  importedFromJson: string | null;
  headless: number | null;
  messageCount: number;
  byteSize: number;
  activityHashes: string;
  recordJson: string;
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Split a (persisted-form) session into its list columns, stats and record
 * JSON. `keys` are the transcript's `activityKeys` when the caller already
 * computed them.
 */
export function splitSessionRecord(
  data: SessionData,
  messageJsons: string[],
  keys: string[] = activityKeys(data.messages)
): SplitSessionRecord {
  const rest: Record<string, unknown> = { ...data };
  delete rest.messages;
  for (const field of LIST_COLUMN_FIELDS) delete rest[field];
  const recordJson = JSON.stringify(rest);
  const byteSize = messageJsons.reduce((total, json) => total + json.length, 0) + recordJson.length;
  return {
    id: data.id,
    title: optionalString(data.title),
    workspaceRoot: optionalString(data.workspaceRoot),
    projectName: optionalString(data.projectName),
    repoRoot: optionalString(data.repoRoot),
    worktreePath: optionalString(data.worktreePath),
    gitBranch: optionalString(data.gitBranch),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    archivedAt: optionalNumber(data.archivedAt),
    pinnedAt: optionalNumber(data.pinnedAt),
    originJson: data.origin ? JSON.stringify(data.origin) : null,
    openedAt: optionalString(data.openedAt),
    importedFromJson: data.importedFrom ? JSON.stringify(data.importedFrom) : null,
    headless: data.headless ? 1 : null,
    // The sidebar counts user turns.
    messageCount: data.messages.filter((message) => message.role === "user").length,
    byteSize,
    activityHashes: JSON.stringify([...keys].sort()),
    recordJson
  };
}

/** True when the persisted row already carries this exact content (no-op save). */
export function splitMatchesRow(row: SessionRow, split: SplitSessionRecord): boolean {
  return (
    row.title === split.title &&
    row.workspaceRoot === split.workspaceRoot &&
    row.projectName === split.projectName &&
    row.repoRoot === split.repoRoot &&
    row.worktreePath === split.worktreePath &&
    row.gitBranch === split.gitBranch &&
    row.createdAt === split.createdAt &&
    row.updatedAt === split.updatedAt &&
    row.archivedAt === split.archivedAt &&
    row.pinnedAt === split.pinnedAt &&
    row.originJson === split.originJson &&
    row.openedAt === split.openedAt &&
    row.importedFromJson === split.importedFromJson &&
    row.headless === split.headless &&
    row.messageCount === split.messageCount &&
    row.byteSize === split.byteSize &&
    row.activityHashes === split.activityHashes &&
    row.recordJson === split.recordJson
  );
}

export function toSessionRow(id: string, split: SplitSessionRecord, rev: number): SessionRow {
  return { ...split, rev };
}

/** Rebuild `SessionData` from a row plus its parsed messages (transcript order). */
export function assembleSessionData(
  row: SessionRow,
  messages: SessionData["messages"]
): SessionData {
  const record = JSON.parse(row.recordJson) as Record<string, unknown>;
  return {
    ...record,
    id: row.id,
    ...(row.title !== null ? { title: row.title } : {}),
    ...(row.workspaceRoot !== null ? { workspaceRoot: row.workspaceRoot } : {}),
    ...(row.projectName !== null ? { projectName: row.projectName } : {}),
    ...(row.repoRoot !== null ? { repoRoot: row.repoRoot } : {}),
    ...(row.worktreePath !== null ? { worktreePath: row.worktreePath } : {}),
    ...(row.gitBranch !== null ? { gitBranch: row.gitBranch } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.archivedAt !== null ? { archivedAt: row.archivedAt } : {}),
    ...(row.pinnedAt !== null ? { pinnedAt: row.pinnedAt } : {}),
    ...readSessionRunOriginColumns(row),
    messages
  } as SessionData;
}

/** Metadata-only view of a row (save-side field merge never reads messages). */
export function assembleSessionMetadata(row: SessionRow): SessionData {
  return assembleSessionData(row, []);
}

/** Activity keys of a stored row, sorted as `splitSessionRecord` writes them. */
export function storedActivityHashes(row: SessionRow): string[] {
  const parsed: unknown = JSON.parse(row.activityHashes);
  return Array.isArray(parsed) ? (parsed as string[]) : [];
}

/** Insert-ready message rows for `messages[from..]` of a persisted transcript. */
export function messageRowsFor(
  messages: SessionData["messages"],
  messageJsons: string[],
  from: number,
  restoreIndexes: Array<number | null>
): Array<{
  seq: number;
  restoreIndex: number | null;
  orderValue: number;
  role: string;
  createdAt: number;
  json: string;
}> {
  const rows = [];
  for (let seq = from; seq < messages.length; seq += 1) {
    const message = messages[seq]!;
    const restoreIndex = restoreIndexes[seq] ?? null;
    rows.push({
      seq,
      restoreIndex,
      orderValue: typeof message.order === "number" ? message.order : (restoreIndex ?? seq) + 1,
      // Legacy transcripts can carry a message without these; the NOT NULL
      // columns are index keys, the message JSON keeps what was stored.
      role: typeof message.role === "string" ? message.role : "",
      createdAt: Number.isFinite(message.createdAt) ? message.createdAt : 0,
      json: messageJsons[seq]!
    });
  }
  return rows;
}
