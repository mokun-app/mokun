/**
 * A knowledge index in the storage shape before schema v5 — the DDL below is
 * the old schema verbatim — filled with invented content. Test support for the
 * migration tests.
 */

import { DatabaseSync } from "node:sqlite";

import { displayPath, stableFileId } from "./project-knowledge-helpers.js";
import { toWordFtsQuery, trigramTerms } from "./project-knowledge-search.js";

const V4_DDL = `
  CREATE TABLE project_knowledge_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE project_knowledge_files (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    source_kind TEXT NOT NULL CHECK(source_kind IN ('document', 'read-only', 'code')),
    size_bytes INTEGER NOT NULL,
    mtime_ms REAL NOT NULL,
    content_hash TEXT NOT NULL,
    indexed_at INTEGER NOT NULL,
    error TEXT
  );
  CREATE TABLE project_knowledge_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_id TEXT NOT NULL,
    path TEXT NOT NULL,
    title TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    text TEXT NOT NULL,
    token_estimate INTEGER NOT NULL,
    indexed_at INTEGER NOT NULL,
    ref TEXT,
    kind TEXT NOT NULL DEFAULT 'chunk',
    FOREIGN KEY(file_id) REFERENCES project_knowledge_files(id) ON DELETE CASCADE
  );
  CREATE TABLE project_knowledge_embeddings (
    chunk_id INTEGER NOT NULL,
    model TEXT NOT NULL,
    dimensions INTEGER NOT NULL,
    vector_json TEXT NOT NULL,
    PRIMARY KEY(chunk_id, model),
    FOREIGN KEY(chunk_id) REFERENCES project_knowledge_chunks(id) ON DELETE CASCADE
  );
  CREATE VIRTUAL TABLE project_knowledge_fts USING fts5(
    chunk_id UNINDEXED, path, title, text, tokenize = 'unicode61 remove_diacritics 2'
  );
  CREATE VIRTUAL TABLE project_knowledge_trigram USING fts5(
    chunk_id UNINDEXED, text, tokenize = 'trigram'
  );
  CREATE INDEX idx_project_knowledge_files_path ON project_knowledge_files(path);
  CREATE INDEX idx_project_knowledge_chunks_file ON project_knowledge_chunks(file_id);
  CREATE INDEX idx_project_knowledge_chunks_path ON project_knowledge_chunks(path);
  CREATE INDEX idx_project_knowledge_chunks_kind ON project_knowledge_chunks(kind);
  CREATE INDEX idx_project_knowledge_embeddings_model ON project_knowledge_embeddings(model);
  INSERT INTO project_knowledge_meta VALUES ('schema_version', '4');
`;

export interface V4Chunk {
  title: string;
  text: string;
  /** The stored `vector_json` text; a number array is serialized as the old writer did. */
  vector?: number[] | string;
}

export interface V4File {
  /** Absolute path. */
  path: string;
  chunks: V4Chunk[];
  /** Defaults to a fingerprint no real file matches. */
  contentHash?: string;
}

export const V4_MODEL = "fixture-model";

/** Deterministic un-rounded doubles, as a model returns them. */
export function fixtureVector(seed: number, dimensions = 8): number[] {
  return Array.from({ length: dimensions }, (_, i) => Math.sin(seed * 12.9898 + i * 78.233) / 3);
}

/** Returns the chunk ids in file order. */
export function writeV4Index(
  dbPath: string,
  workspaceRoot: string,
  files: readonly V4File[],
  options: { orphans?: boolean } = {}
): number[] {
  const db = new DatabaseSync(dbPath);
  const ids: number[] = [];
  try {
    db.exec(V4_DDL);
    // Rows without a parent need enforcement off, and the pragma is a no-op inside a transaction.
    if (options.orphans) db.exec("PRAGMA foreign_keys = OFF");
    db.exec("BEGIN");
    const insertFile = db.prepare(
      "INSERT INTO project_knowledge_files VALUES (?, ?, ?, 'document', 100, 1, ?, 1, NULL)"
    );
    const insertChunk = db.prepare(
      `INSERT INTO project_knowledge_chunks (file_id, path, title, chunk_index, text, token_estimate, indexed_at)
       VALUES (?, ?, ?, ?, ?, 8, 1)`
    );
    const insertVector = db.prepare("INSERT INTO project_knowledge_embeddings VALUES (?, ?, 8, ?)");
    const insertWord = db.prepare(
      "INSERT INTO project_knowledge_fts (chunk_id, path, title, text) VALUES (?, ?, ?, ?)"
    );
    const insertTrigram = db.prepare(
      "INSERT INTO project_knowledge_trigram (chunk_id, text) VALUES (?, ?)"
    );
    const addChunk = (fileId: string, filePath: string, chunk: V4Chunk, index: number): number => {
      const id = Number(
        insertChunk.run(fileId, filePath, chunk.title, index, chunk.text).lastInsertRowid
      );
      insertWord.run(String(id), displayPath(workspaceRoot, filePath), chunk.title, chunk.text);
      insertTrigram.run(String(id), `${chunk.title}\n${chunk.text}`);
      const vector = chunk.vector ?? fixtureVector(id);
      insertVector.run(id, V4_MODEL, typeof vector === "string" ? vector : JSON.stringify(vector));
      return id;
    };
    for (const file of files) {
      const fileId = stableFileId(file.path);
      insertFile.run(fileId, file.path, file.path, file.contentHash ?? "v4:0:0");
      file.chunks.forEach((chunk, index) => ids.push(addChunk(fileId, file.path, chunk, index)));
    }
    if (options.orphans) {
      addChunk("ghost-file", "/gone/ghost.md", { title: "ghost", text: "Geisterchunk" }, 0);
      insertVector.run(99_999, V4_MODEL, JSON.stringify(fixtureVector(1)));
    }
    db.exec("COMMIT");
  } finally {
    db.close();
  }
  return ids;
}

/** Chunk ids the pre-v5 word lane returns (same query builder, `chunk_id` keyed). */
export function legacyWordHits(db: DatabaseSync, query: string): number[] {
  const rows = db
    .prepare(
      `SELECT c.id FROM project_knowledge_fts f
       JOIN project_knowledge_chunks c ON c.id = CAST(f.chunk_id AS INTEGER)
       WHERE project_knowledge_fts MATCH ? AND c.kind != 'card' ORDER BY c.id`
    )
    .all(toWordFtsQuery(query)) as Array<{ id: number }>;
  return rows.map((row) => row.id);
}

/** Chunk ids the pre-v5 trigram lane returns: each term as a phrase, OR'd. */
export function legacyTrigramHits(db: DatabaseSync, query: string): number[] {
  const match = trigramTerms(query)
    .map((term) => `"${term}"`)
    .join(" OR ");
  if (!match) return [];
  const rows = db
    .prepare(
      `SELECT c.id FROM project_knowledge_trigram t
       JOIN project_knowledge_chunks c ON c.id = CAST(t.chunk_id AS INTEGER)
       WHERE project_knowledge_trigram MATCH ? AND c.kind != 'card' ORDER BY c.id`
    )
    .all(match) as Array<{ id: number }>;
  return rows.map((row) => row.id);
}
