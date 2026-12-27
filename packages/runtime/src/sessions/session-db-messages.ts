/** The `messages` table: a session's transcript rows and restore-order paging. */

import type { DatabaseSync } from "node:sqlite";

import { prepared } from "./session-db.js";

export interface SessionMessageRow {
  seq: number;
  restoreIndex: number | null;
  orderValue: number;
  role: string;
  createdAt: number;
  json: string;
}

/** Stored message JSON in transcript order (for append-diffing a save). */
export function selectSessionMessageJsons(db: DatabaseSync, id: string): string[] {
  const rows = prepared(
    db,
    "SELECT message_json FROM messages WHERE session_id = ? ORDER BY seq ASC"
  ).all(id) as Array<{ message_json: string }>;
  return rows.map((row) => row.message_json);
}

export function selectSessionMessageJsonAt(
  db: DatabaseSync,
  id: string,
  seq: number
): string | undefined {
  const row = prepared(
    db,
    "SELECT message_json FROM messages WHERE session_id = ? AND seq = ?"
  ).get(id, seq) as { message_json: string } | undefined;
  return row?.message_json;
}

/** Number of stored message rows (`seq` runs 0..n-1); a keyed lookup, not a scan. */
export function selectSessionMessageCount(db: DatabaseSync, id: string): number {
  const row = prepared(
    db,
    "SELECT COALESCE(MAX(seq) + 1, 0) AS total FROM messages WHERE session_id = ?"
  ).get(id) as { total: number };
  return row.total;
}

export function deleteMessagesFrom(db: DatabaseSync, id: string, seq: number): void {
  prepared(db, "DELETE FROM messages WHERE session_id = ? AND seq >= ?").run(id, seq);
}

/** Write message rows: new positions are inserted, a stored position is overwritten. */
export function upsertMessages(db: DatabaseSync, id: string, rows: SessionMessageRow[]): void {
  const stmt = prepared(
    db,
    `INSERT INTO messages (session_id, seq, restore_index, order_value, role, created_at, message_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (session_id, seq) DO UPDATE SET
       restore_index = excluded.restore_index,
       order_value = excluded.order_value,
       role = excluded.role,
       created_at = excluded.created_at,
       message_json = excluded.message_json`
  );
  for (const row of rows) {
    stmt.run(id, row.seq, row.restoreIndex, row.orderValue, row.role, row.createdAt, row.json);
  }
}

/** A stored message row without its JSON. */
export type SessionMessageLayout = Omit<SessionMessageRow, "json">;

/** Index columns of the stored rows from `seq` on, in order; the (possibly large) JSON is not read. */
export function selectSessionMessageLayouts(
  db: DatabaseSync,
  id: string,
  seq: number
): SessionMessageLayout[] {
  const rows = prepared(
    db,
    `SELECT seq, restore_index, order_value, role, created_at FROM messages
     WHERE session_id = ? AND seq >= ? ORDER BY seq ASC`
  ).all(id, seq) as Array<{
    seq: number;
    restore_index: number | null;
    order_value: number;
    role: string;
    created_at: number;
  }>;
  return rows.map((row) => ({
    seq: row.seq,
    restoreIndex: row.restore_index,
    orderValue: row.order_value,
    role: row.role,
    createdAt: row.created_at
  }));
}

export function deleteAllMessages(db: DatabaseSync, id: string): void {
  prepared(db, "DELETE FROM messages WHERE session_id = ?").run(id);
}

export interface RestorableMessagePage {
  messages: Array<{ restoreIndex: number; json: string }>;
  olderAvailable: boolean;
}

type PageRow = {
  restore_index: number;
  order_value: number;
  message_json: string;
};

/**
 * The `selectPage` contract from a range query: the LAST `limit` restorable
 * messages with `order < beforeOrder`, in restore order, plus whether older
 * ones remain. `beforeOrder` is exclusive; Infinity pages from the top.
 */
export function selectMessagePage(
  db: DatabaseSync,
  id: string,
  beforeOrder: number,
  limit: number
): RestorableMessagePage {
  const cursor = Number.isFinite(beforeOrder) ? beforeOrder : null;
  const rows = (
    cursor === null
      ? (prepared(
          db,
          `SELECT restore_index, order_value, message_json FROM messages
             WHERE session_id = ? AND restore_index IS NOT NULL
             ORDER BY restore_index DESC LIMIT ?`
        ).all(id, limit) as PageRow[])
      : (prepared(
          db,
          `SELECT restore_index, order_value, message_json FROM messages
             WHERE session_id = ? AND restore_index IS NOT NULL AND order_value < ?
             ORDER BY restore_index DESC LIMIT ?`
        ).all(id, cursor, limit) as PageRow[])
  ).reverse();
  const messages = rows.map((row) => ({
    restoreIndex: row.restore_index,
    json: row.message_json
  }));
  const oldestOrder = messages[0] ? rows[0]!.order_value : undefined;
  const older =
    typeof oldestOrder === "number"
      ? prepared(
          db,
          "SELECT 1 AS present FROM messages WHERE session_id = ? AND restore_index IS NOT NULL AND order_value < ? LIMIT 1"
        ).get(id, oldestOrder)
      : undefined;
  return { messages, olderAvailable: older !== undefined };
}

/**
 * The restorable rows around a page `first..last` (restore indexes) that complete its turns:
 * back to the user row that opened the first one (or to the transcript start), and on to the
 * next user row. `whole` takes every row before and after the page instead.
 */
export function selectTurnNeighbours(
  db: DatabaseSync,
  id: string,
  page: { first: number; last: number },
  whole: boolean
): { before: RestorableMessagePage["messages"]; after: RestorableMessagePage["messages"] } {
  const opener = prepared(
    db,
    `SELECT MAX(restore_index) AS bound FROM messages
     WHERE session_id = ? AND restore_index <= ? AND role = 'user'`
  ).get(id, page.first) as { bound: number | null };
  const closer = prepared(
    db,
    `SELECT MIN(restore_index) AS bound FROM messages
     WHERE session_id = ? AND restore_index > ? AND role = 'user'`
  ).get(id, page.last) as { bound: number | null };
  const start = whole ? 0 : (opener.bound ?? 0);
  const end = whole ? Number.MAX_SAFE_INTEGER : (closer.bound ?? Number.MAX_SAFE_INTEGER);
  return {
    before: selectRestorableRange(db, id, start, page.first),
    after: selectRestorableRange(db, id, page.last + 1, end)
  };
}

/** Restorable rows with `from <= restore_index < to`, in restore order. */
function selectRestorableRange(
  db: DatabaseSync,
  id: string,
  from: number,
  to: number
): RestorableMessagePage["messages"] {
  const rows = prepared(
    db,
    `SELECT restore_index, message_json FROM messages
     WHERE session_id = ? AND restore_index >= ? AND restore_index < ?
     ORDER BY restore_index ASC`
  ).all(id, from, to) as Array<{ restore_index: number; message_json: string }>;
  return rows.map((row) => ({ restoreIndex: row.restore_index, json: row.message_json }));
}
