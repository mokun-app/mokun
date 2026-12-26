/**
 * Disk bytes per index family, from `dbstat`. It reads every page of the file,
 * so the size budget asks the checkpoint worker's connection for it instead of
 * scanning on the runtime's main thread (`project-knowledge-checkpoint-host.ts`).
 */

import type { DatabaseSync } from "node:sqlite";

import { noteSuppressedError } from "../utils/unknown-error.js";
import type {
  KnowledgeFamilyBytes,
  KnowledgeFootprintFamily,
  KnowledgeTableBytes
} from "./project-knowledge-types.js";

const TABLE_PREFIX = "project_knowledge_";

/** Family of a `dbstat` object name: a table, its `idx_` indexes and its autoindexes. */
function footprintFamily(name: string): KnowledgeFootprintFamily {
  const base = name.replace(/^sqlite_autoindex_/, "").replace(/^idx_/, "");
  const owns = (table: string) => base === table || base.startsWith(`${table}_`);
  if (!base.startsWith(TABLE_PREFIX)) return "other";
  if (owns(`${TABLE_PREFIX}embeddings`)) return "embeddings";
  if (owns(`${TABLE_PREFIX}chunks`)) return "chunks";
  if (owns(`${TABLE_PREFIX}fts`)) return "wordFts";
  if (owns(`${TABLE_PREFIX}trigram`)) return "trigram";
  if (owns(`${TABLE_PREFIX}files`)) return "files";
  return "other";
}

/** Disk bytes per index family from `dbstat`, which reads every page; null without `dbstat`. */
export function readKnowledgeFamilies(
  db: DatabaseSync
): { families: KnowledgeFamilyBytes; tables: KnowledgeTableBytes[] } | null {
  try {
    const rows = db
      .prepare("SELECT name, SUM(pgsize) AS bytes FROM dbstat GROUP BY name ORDER BY bytes DESC")
      .all() as Array<{ name: string; bytes: number }>;
    const families: KnowledgeFamilyBytes = {
      embeddings: 0,
      chunks: 0,
      wordFts: 0,
      trigram: 0,
      files: 0,
      other: 0
    };
    const tables = rows.map((row) => ({
      name: row.name,
      family: footprintFamily(row.name),
      bytes: Number(row.bytes)
    }));
    for (const table of tables) families[table.family] += table.bytes;
    return { families, tables };
  } catch (error) {
    noteSuppressedError("project-knowledge-families.dbstat", error, "probe");
    return null;
  }
}
