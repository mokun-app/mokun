/**
 * Vectors survive a re-index of unchanged text. A changed file is replaced
 * whole — its chunks are deleted and written again — yet most of them usually
 * read exactly as before: a one-line edit, or only the mtime moved (a checkout,
 * a copy). A vector depends on nothing but the embedded text and the model, so
 * the replaced file's vectors are taken by that text and handed to every new
 * chunk with the same text; only chunks whose text changed wait for the backfill.
 */

import type { DatabaseSync, StatementSync } from "node:sqlite";

import { EMBEDDED_TEXT_SQL, embeddedChunkText } from "./project-knowledge-embed-backfill.js";
import { rowsOf } from "../utils/sqlite-file.js";

interface CarriedVector {
  model: string;
  dimensions: number;
  vector: Uint8Array;
}

export interface VectorCarry {
  /** Gives `chunkId` the vectors a replaced chunk with the same embedded text had. */
  give(chunkId: number, title: string, text: string): void;
}

/** Read before the file's chunks are deleted (their vectors go with them). */
export function takeFileVectors(db: DatabaseSync, fileId: string): VectorCarry {
  const rows = rowsOf<CarriedVector & { body: string }>(
    db.prepare(
      `SELECT ${EMBEDDED_TEXT_SQL} AS body, e.model, e.dimensions, e.vector
       FROM project_knowledge_chunks c
       JOIN project_knowledge_embeddings e ON e.chunk_id = c.id
       WHERE c.file_id = ?`
    ),
    fileId
  );
  const byBody = new Map<string, CarriedVector[]>();
  for (const { body, ...vector } of rows) {
    const list = byBody.get(body) ?? [];
    if (!list.some((held) => held.model === vector.model)) list.push(vector);
    byBody.set(body, list);
  }
  let insert: StatementSync | null = null;
  return {
    give(chunkId, title, text) {
      const vectors = byBody.get(embeddedChunkText(title, text));
      if (!vectors) return;
      insert ??= db.prepare(
        `INSERT OR IGNORE INTO project_knowledge_embeddings (chunk_id, model, dimensions, vector)
         VALUES (?, ?, ?, ?)`
      );
      for (const { model, dimensions, vector } of vectors) {
        insert.run(chunkId, model, dimensions, vector);
      }
    }
  };
}
