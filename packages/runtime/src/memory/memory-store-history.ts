/**
 * What a memory replaced, and when a record held.
 *
 * A replaced record stays in the table in state `superseded`: its `supersedes`
 * names the record that took its place and `deleted_at` is the moment it
 * stopped holding. Following those links from a live record gives its earlier
 * versions; filtering on the two timestamps gives what held on a given day.
 */

import type { DatabaseSync } from "node:sqlite";
import { rowsOf } from "../utils/sqlite-file.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { rowToRecord, type SqlRow } from "./memory-store-schema.js";
import type { MemoryRecord } from "./types.js";

/** SQLite's default bound-parameter limit is 999; ids are deleted in batches below it. */
const ID_BATCH = 500; // @provenance external

/** The records `successorId` replaced, newest replacement first. */
export function replacedBy(db: DatabaseSync, successorId: string, limit: number): MemoryRecord[] {
  const rows = rowsOf<SqlRow>(
    db.prepare(
      "SELECT * FROM memories WHERE state = 'superseded' AND supersedes = ? ORDER BY deleted_at DESC, created_at DESC LIMIT ?"
    ),
    successorId,
    limit
  );
  return rows.map((row) => rowToRecord(row));
}

/** Ids of every earlier version below `id`: what it replaced, and what those replaced. */
export function replacedChainIds(db: DatabaseSync, id: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>([id]);
  let frontier = [id];
  const statement = db.prepare(
    "SELECT id FROM memories WHERE state = 'superseded' AND supersedes = ?"
  );
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const successor of frontier) {
      for (const row of rowsOf<{ id: string }>(statement, successor)) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        found.push(row.id);
        next.push(row.id);
      }
    }
    frontier = next;
  }
  return found;
}

/**
 * Remove a memory together with its earlier versions, in one transaction:
 * they leave the `superseded` state with it, so no read of the past can bring
 * back a fact the user deleted. Returns the number of versions it retired.
 */
export function removeWithEarlierVersions(db: DatabaseSync, id: string, now: number): number {
  const ids = [id, ...replacedChainIds(db, id)];
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const batch of batches(ids)) {
      db.prepare(
        `UPDATE memories SET state = 'deleted', deleted_at = ?, last_validated_at = ? WHERE id IN (${placeholders(batch)})`
      ).run(now, now, ...batch);
    }
    db.exec("COMMIT");
  } catch (error) {
    rollback(db);
    throw error;
  }
  return ids.length - 1;
}

/**
 * Earlier versions whose successor is gone or deleted (a build that did not
 * retire the chain deleted it, or its purge cut the link) leave the history:
 * what the user removed must not come back through a read of the past. Runs
 * to a fixed point, since retiring one version orphans the one before it.
 */
export function retireOrphanedVersions(db: DatabaseSync, now: number): number {
  const statement = db.prepare(
    `UPDATE memories SET state = 'deleted', deleted_at = COALESCE(deleted_at, ?)
     WHERE state = 'superseded'
       AND (supersedes IS NULL
            OR supersedes NOT IN (SELECT id FROM memories WHERE state != 'deleted'))`
  );
  let retired = 0;
  for (;;) {
    const changed = Number(statement.run(now).changes);
    if (changed === 0) return retired;
    retired += changed;
  }
}

/**
 * SQL for "held at `asOf`": live or replaced, begun by then, and not yet
 * replaced then. `alias` is the table alias with its dot, or empty.
 */
export function heldAtClause(alias: "" | "m.", asOf: number): { sql: string; params: number[] } {
  return {
    sql: `${alias}state IN ('live', 'superseded') AND COALESCE(${alias}valid_from, ${alias}created_at) <= ? AND (${alias}state = 'live' OR ${alias}deleted_at > ?)`,
    params: [asOf, asOf]
  };
}

/**
 * Remove tombstones for good and return how many rows went. With a `cutoff`
 * only what left the live state before it goes, and a replaced record stays as
 * long as the record that replaced it is still stored: it is that memory's
 * history. Without one every row that is not live goes.
 */
export function purgeTombstoneRows(db: DatabaseSync, cutoff: number | undefined): number {
  db.exec(
    "DELETE FROM memory_embeddings WHERE memory_id IN (SELECT id FROM memories WHERE state != 'live')"
  );
  const doomed = purgeableIds(db, cutoff);
  if (doomed.length === 0) return 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    let removed = 0;
    for (const batch of batches(doomed)) {
      const list = placeholders(batch);
      // A record that names a doomed row would block its delete (foreign key).
      db.prepare(`UPDATE memories SET supersedes = NULL WHERE supersedes IN (${list})`).run(
        ...batch
      );
      removed += Number(
        db.prepare(`DELETE FROM memories WHERE id IN (${list})`).run(...batch).changes
      );
    }
    db.exec("COMMIT");
    return removed;
  } catch (error) {
    rollback(db);
    throw error;
  }
}

function rollback(db: DatabaseSync): void {
  try {
    db.exec("ROLLBACK");
  } catch (rollbackError) {
    noteSuppressedError("memory-store-history.rollback", rollbackError, "probe");
  }
}

function purgeableIds(db: DatabaseSync, cutoff: number | undefined): string[] {
  if (cutoff === undefined) {
    return rowsOf<{ id: string }>(db.prepare("SELECT id FROM memories WHERE state != 'live'")).map(
      (row) => row.id
    );
  }
  return rowsOf<{ id: string }>(
    db.prepare(
      `SELECT id FROM memories
       WHERE state != 'live'
         AND COALESCE(deleted_at, last_validated_at) < ?
         AND NOT (
           state = 'superseded'
           AND supersedes IS NOT NULL
           AND supersedes IN (SELECT id FROM memories WHERE state != 'deleted')
         )`
    ),
    cutoff
  ).map((row) => row.id);
}

function placeholders(values: readonly unknown[]): string {
  return values.map(() => "?").join(", ");
}

function* batches(ids: readonly string[]): Generator<string[]> {
  for (let start = 0; start < ids.length; start += ID_BATCH) {
    yield ids.slice(start, start + ID_BATCH);
  }
}
