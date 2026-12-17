/**
 * A knowledge index in the storage shape before schema v5 — the DDL below is
 * the old schema verbatim — filled with invented content. Test support for the
 * tests that an older index is discarded.
 */

import { DatabaseSync } from "node:sqlite";

import { displayPath, stableFileId } from "./project-knowledge-helpers.js";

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

export interface V4File {
  /** Absolute path. */
  path: string;
  chunks: Array<{ title: string; text: string }>;
}

/** Writes `files` as a schema v4 index at `dbPath`. */
export function writeV4Index(
  dbPath: string,
  workspaceRoot: string,
  files: readonly V4File[]
): void {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(V4_DDL);
    db.exec("BEGIN");
    const insertFile = db.prepare(
      "INSERT INTO project_knowledge_files VALUES (?, ?, ?, 'document', 100, 1, 'v4:0:0', 1, NULL)"
    );
    const insertChunk = db.prepare(
      `INSERT INTO project_knowledge_chunks (file_id, path, title, chunk_index, text, token_estimate, indexed_at)
       VALUES (?, ?, ?, ?, ?, 8, 1)`
    );
    const insertVector = db.prepare(
      "INSERT INTO project_knowledge_embeddings VALUES (?, 'm', 2, '[0.5,0.25]')"
    );
    const insertWord = db.prepare(
      "INSERT INTO project_knowledge_fts (chunk_id, path, title, text) VALUES (?, ?, ?, ?)"
    );
    for (const file of files) {
      const fileId = stableFileId(file.path);
      insertFile.run(fileId, file.path, file.path);
      file.chunks.forEach((chunk, index) => {
        const id = Number(
          insertChunk.run(fileId, file.path, chunk.title, index, chunk.text).lastInsertRowid
        );
        insertWord.run(String(id), displayPath(workspaceRoot, file.path), chunk.title, chunk.text);
        insertVector.run(id);
      });
    }
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
