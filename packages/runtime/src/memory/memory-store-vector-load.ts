import type { DatabaseSync } from "node:sqlite";

import { decodeVector } from "../embeddings/vector-codec.js";
import { CooperativeSlice, STEPS_PER_CLOCK_READ } from "../utils/cooperative-slice.js";

/**
 * Rows per statement at 768 dimensions: the granularity of a stall.
 * @provenance design
 */
const PAGE_ROWS = 32;
/**
 * Shorter than the default slice: the first slice also pays for a cold JIT and statement prepare.
 * @provenance design
 */
const LOAD_SLICE_MS = 10;

/** The numbers of a stored vector (Float32 precision), or null for an empty or truncated blob. */
export function storedVector(blob: Uint8Array): number[] | null {
  const vector = decodeVector(blob);
  return vector && Array.from(vector);
}

/**
 * The live vectors of `model` across `workspaceHashes`, read in rowid-keyset
 * pages with a yield between them, so a cold load never holds the event loop
 * for the whole table. `CROSS JOIN` pins the scan order to the embeddings
 * table; a row re-stored mid-load gets a new rowid and is read again later
 * (same key, last value wins).
 */
export async function loadLiveVectors(
  db: DatabaseSync,
  model: string,
  workspaceHashes: readonly string[],
  slice: CooperativeSlice = new CooperativeSlice(LOAD_SLICE_MS)
): Promise<Map<string, number[]>> {
  const placeholders = workspaceHashes.map(() => "?").join(", ");
  const page = db.prepare(
    `SELECT e.rowid AS row_id, e.memory_id, e.vector FROM memory_embeddings e
     CROSS JOIN memories m ON m.id = e.memory_id
     WHERE e.rowid > ? AND e.model = ? AND m.workspace_hash IN (${placeholders}) AND m.state = 'live'
     ORDER BY e.rowid LIMIT ${PAGE_ROWS}`
  );
  const vectors = new Map<string, number[]>();
  let after = 0;
  for (;;) {
    const rows = page.all(after, model, ...workspaceHashes) as Array<{
      row_id: number;
      memory_id: string;
      vector: Uint8Array;
    }>;
    for (const row of rows) {
      const vector = storedVector(row.vector);
      if (vector) vectors.set(row.memory_id, vector);
    }
    if (rows.length < PAGE_ROWS) return vectors;
    after = rows[rows.length - 1]!.row_id;
    if (slice.expired(STEPS_PER_CLOCK_READ)) await slice.yield();
  }
}
