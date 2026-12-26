/** Counts and staleness over the live memory records. */

import type { DatabaseSync } from "node:sqlite";

import type { MemoryCategory, StaleMemory } from "./types.js";

/**
 * Get all stale memories (older than maxAgeDays with confidence below minConfidence).
 * `age_days` needs the `unixepoch` modifier — `julianday(number)` alone treats
 * the millisecond timestamp as a raw Julian Day Number and yields garbage.
 */
export function readStaleMemories(
  db: DatabaseSync,
  maxAgeDays: number,
  minConfidence: number
): StaleMemory[] {
  const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;

  const query = `SELECT id, topic, last_validated_at, confidence, (julianday('now') - julianday(created_at / 1000.0, 'unixepoch')) as age_days FROM live_memories WHERE last_validated_at < ? AND confidence < ? ORDER BY last_validated_at ASC`;

  const rows = db.prepare(query).all(cutoff, minConfidence) as Array<{
    id: string;
    topic: string;
    last_validated_at: number;
    confidence: number;
    age_days: number;
  }>;

  return rows.map((row) => ({
    id: row.id,
    topic: row.topic,
    lastValidatedAt: row.last_validated_at,
    confidence: row.confidence,
    ageDays: Math.round(row.age_days * 10) / 10
  }));
}

/** Count memories by category for a workspace */
export function countMemoriesByCategory(
  db: DatabaseSync,
  workspaceHash: string
): Record<MemoryCategory, number> {
  const categories: MemoryCategory[] = [
    "project-structure",
    "decision",
    "convention",
    "fact",
    "context",
    "preference"
  ];
  const result: Record<string, number> = {};

  for (const category of categories) {
    // Match totalCount's live-record filter — tombstones (confidence zeroed
    // by soft delete) must not linger as category counts in the UI.
    const row = db
      .prepare(
        "SELECT COUNT(*) as count FROM live_memories WHERE workspace_hash = ? AND category = ?"
      )
      .get(workspaceHash, category) as { count: number };
    result[category] = row.count;
  }

  return result;
}

/** Get total memory count for a workspace */
export function countMemories(db: DatabaseSync, workspaceHash?: string): number {
  const query = workspaceHash
    ? "SELECT COUNT(*) as count FROM live_memories WHERE workspace_hash = ?"
    : "SELECT COUNT(*) as count FROM live_memories";

  const row = workspaceHash
    ? (db.prepare(query).get(workspaceHash) as { count: number })
    : (db.prepare(query).get() as { count: number });

  return row.count;
}
