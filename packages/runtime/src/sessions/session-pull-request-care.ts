import type { DatabaseSync } from "node:sqlite";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { ensureColumn } from "./session-db-columns.js";
import { ensureSessionDb, prepared } from "./session-db.js";

/**
 * `sessions.pull_request_care_json`: the pull request a chat looks after, owned
 * by `agent/pull-request-care`. A column of its own, written without the chat's
 * record: a look at GitHub is no change of the transcript. It goes with the chat.
 */
const COLUMN = "pull_request_care_json";

const ready = new WeakSet<DatabaseSync>();

function careDb(): DatabaseSync {
  const db = ensureSessionDb();
  if (!ready.has(db) && ensureColumn(db, COLUMN, "TEXT")) ready.add(db);
  return db;
}

const LOOKED_AFTER = `${COLUMN} IS NOT NULL AND archived_at IS NULL`;

/** The stored text of one chat; undefined when it has none, is archived or gone. */
export function readSessionPullRequestCare(sessionId: string): string | undefined {
  try {
    const row = prepared(
      careDb(),
      `SELECT ${COLUMN} AS json FROM sessions WHERE id = ? AND ${LOOKED_AFTER}`
    ).get(sessionId) as { json: string } | undefined;
    return row?.json;
  } catch (error) {
    noteSuppressedError("session-pull-request-care.read", error, "best-effort");
    return undefined;
  }
}

/** The chats that have one, archived chats left out. */
export function listSessionPullRequestCare(): string[] {
  try {
    const rows = prepared(
      careDb(),
      `SELECT id FROM sessions WHERE ${LOOKED_AFTER}`
    ).all() as Array<{
      id: string;
    }>;
    return rows.map((row) => row.id);
  } catch (error) {
    noteSuppressedError("session-pull-request-care.list", error, "best-effort");
    return [];
  }
}

/** Writes or clears it. False when the chat is not stored or the database could not be written. */
export function writeSessionPullRequestCare(sessionId: string, json: string | null): boolean {
  try {
    const result = prepared(careDb(), `UPDATE sessions SET ${COLUMN} = ? WHERE id = ?`).run(
      json,
      sessionId
    );
    return Number(result.changes) > 0;
  } catch (error) {
    noteSuppressedError("session-pull-request-care.write", error, "best-effort");
    return false;
  }
}
