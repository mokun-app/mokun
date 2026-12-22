import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { rowsOf } from "../utils/sqlite-file.js";
import { heldAtClause } from "./memory-store-history.js";
import { rowToRecord, type SqlRow } from "./memory-store-schema.js";
import type { MemoryFilters, MemoryRecord } from "./types.js";

/** The live memories matching `filters`, newest first; with `asOf`, what held at that moment instead. */
export function listMemoryRecords(db: DatabaseSync, filters: MemoryFilters): MemoryRecord[] {
  const conditions: string[] = [];
  const params: SQLInputValue[] = [];

  if (filters.workspaceHash) {
    conditions.push("workspace_hash = ?");
    params.push(filters.workspaceHash);
  }

  if (filters.category) {
    const categories = Array.isArray(filters.category) ? filters.category : [filters.category];
    const placeholders = categories.map(() => "?").join(", ");
    conditions.push(`category IN (${placeholders})`);
    params.push(...categories);
  }

  if (filters.topic) {
    conditions.push("topic = ?");
    params.push(filters.topic);
  }

  if (filters.source) {
    const sources = Array.isArray(filters.source) ? filters.source : [filters.source];
    const placeholders = sources.map(() => "?").join(", ");
    conditions.push(`source IN (${placeholders})`);
    params.push(...sources);
  }

  if (filters.minConfidence !== undefined) {
    conditions.push("confidence >= ?");
    params.push(filters.minConfidence);
  }

  let table = "live_memories";
  if (filters.asOf !== undefined) {
    const held = heldAtClause("", filters.asOf);
    table = "memories";
    conditions.push(held.sql);
    params.push(...held.params);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = filters.maxResults ?? 50;
  params.push(limit);

  const query = `SELECT * FROM ${table} ${whereClause} ORDER BY created_at DESC LIMIT ?`;
  const rows = rowsOf<SqlRow>(db.prepare(query), ...params);

  return rows.map((r) => rowToRecord(r));
}
