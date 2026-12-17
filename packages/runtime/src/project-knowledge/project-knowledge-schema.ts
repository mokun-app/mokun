import type { DatabaseSync } from "node:sqlite";

/**
 * Storage shape of the index, stored in meta `schema_version`. It is not the
 * chunk-shape fingerprint (`INDEX_VERSION`): a storage change must not make
 * every file re-extract and re-embed.
 *
 * 5: vectors are Float32 BLOBs; word FTS and trigram are contentless (rowid =
 * chunk id, the text lives once, in `project_knowledge_chunks`); the file
 * shrinks through incremental vacuum. An index of any other shape is derived
 * data: it is discarded and the next sync fills it again. A higher number is
 * never touched (`openGuardedSqlite` opens it read-only through `user_version`).
 * @provenance contract
 */
export const KNOWLEDGE_SCHEMA_VERSION = 5;

const AUTO_VACUUM_INCREMENTAL = 2;

export function embeddingsTableSql(table: string): string {
  return `
    CREATE TABLE IF NOT EXISTS ${table} (
      chunk_id INTEGER NOT NULL,
      model TEXT NOT NULL,
      dimensions INTEGER NOT NULL,
      vector BLOB NOT NULL,
      PRIMARY KEY(chunk_id, model),
      FOREIGN KEY(chunk_id) REFERENCES project_knowledge_chunks(id) ON DELETE CASCADE
    );`;
}

/**
 * Word lane (bm25 over path / title / text) and trigram lane (infix and
 * compound matches word tokenization cannot find). `detail=none` keeps the
 * trigram index small, at the price of phrase queries: search asks for the
 * AND of a term's trigrams and verifies the substring itself.
 *
 * A chunk's text rows go with it through a trigger, never through a separate
 * DELETE: a `contentless_delete` delete leaves the connection's
 * `last_insert_rowid` at an internal tombstone rowid above 2^53, and
 * `node:sqlite` then throws on every later `run()` that inserts no row. SQLite
 * restores `last_insert_rowid` when a trigger ends, and foreign-key cascades
 * from the files table fire it too.
 */
export function createTextIndexes(db: DatabaseSync): void {
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS project_knowledge_fts USING fts5(
      path, title, text,
      content = '', contentless_delete = 1,
      tokenize = 'unicode61 remove_diacritics 2'
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS project_knowledge_trigram USING fts5(
      title, text,
      content = '', contentless_delete = 1, detail = none,
      tokenize = 'trigram'
    );
    CREATE TRIGGER IF NOT EXISTS project_knowledge_chunks_text_delete
    AFTER DELETE ON project_knowledge_chunks BEGIN
      DELETE FROM project_knowledge_fts WHERE rowid = old.id;
      DELETE FROM project_knowledge_trigram WHERE rowid = old.id;
    END;
  `);
}

export function createEmbeddingsTable(db: DatabaseSync): void {
  db.exec(embeddingsTableSql("project_knowledge_embeddings"));
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_project_knowledge_embeddings_model ON project_knowledge_embeddings(model)"
  );
}

export function tableExists(db: DatabaseSync, name: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
  );
}

export function readKnowledgeSchemaVersion(db: DatabaseSync): number {
  if (!tableExists(db, "project_knowledge_meta")) return 0;
  const row = db
    .prepare("SELECT value FROM project_knowledge_meta WHERE key = 'schema_version'")
    .get() as { value: string } | undefined;
  return Number(row?.value) || 0;
}

export function writeKnowledgeSchemaVersion(db: DatabaseSync, version: number): void {
  db.prepare(
    `INSERT INTO project_knowledge_meta (key, value) VALUES ('schema_version', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(String(version));
  db.exec(`PRAGMA user_version = ${version}`);
}

const PAUSED_META_KEY = "indexing_paused";

/** Indexing paused by the user; kept beside the index it governs, so it outlives a restart. */
export function readKnowledgePaused(db: DatabaseSync): boolean {
  const row = db
    .prepare("SELECT value FROM project_knowledge_meta WHERE key = ?")
    .get(PAUSED_META_KEY) as { value: string } | undefined;
  return row?.value === "1";
}

export function writeKnowledgePaused(db: DatabaseSync, paused: boolean): void {
  db.prepare(
    `INSERT INTO project_knowledge_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(PAUSED_META_KEY, paused ? "1" : "0");
}

/** The chunk and file tables carry every column and constraint the current code writes. */
function hasCurrentTableShape(db: DatabaseSync): boolean {
  const columns = new Set(
    (
      db.prepare("PRAGMA table_info(project_knowledge_chunks)").all() as Array<{ name: string }>
    ).map((column) => column.name)
  );
  const files = db
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'project_knowledge_files'"
    )
    .get() as { sql?: string } | undefined;
  return (
    ["ref", "kind", "embeds"].every((name) => columns.has(name)) &&
    Boolean(files?.sql?.includes("'code'"))
  );
}

const PLAIN_TABLES = [
  "project_knowledge_embeddings",
  "project_knowledge_chunks",
  "project_knowledge_files",
  "project_knowledge_meta"
];

/**
 * Drop every table of the index and give the pages back. The rows are derived
 * from the user's files, so an empty index in the current shape that the next
 * sync fills is the cheapest way out of any state; only the pause is not
 * derived (`initializeProjectKnowledgeSchema` and `clear` carry it over).
 */
export function discardKnowledgeIndex(db: DatabaseSync): void {
  db.exec("PRAGMA foreign_keys = OFF;");
  try {
    // An FTS table owns its shadow tables; they go with it, never on their own.
    for (const table of ["project_knowledge_fts", "project_knowledge_trigram", ...PLAIN_TABLES]) {
      db.exec(`DROP TABLE IF EXISTS ${table}`);
    }
    db.exec("PRAGMA auto_vacuum = INCREMENTAL;");
    db.exec("VACUUM;");
  } finally {
    db.exec("PRAGMA foreign_keys = ON;");
  }
}

/**
 * Open or create the index tables in the current shape. An index written by an
 * older schema is discarded (pause kept) and the next sync rebuilds it; one
 * written by a newer schema is left exactly as it is.
 */
export function initializeProjectKnowledgeSchema(db: DatabaseSync): void {
  const tablesExist = Boolean(
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name GLOB 'project_knowledge_*'"
      )
      .get()
  );
  if (tablesExist) {
    const version = readKnowledgeSchemaVersion(db);
    if (version > KNOWLEDGE_SCHEMA_VERSION) return;
    if (version < KNOWLEDGE_SCHEMA_VERSION || !hasCurrentTableShape(db)) {
      const paused = tableExists(db, "project_knowledge_meta") && readKnowledgePaused(db);
      discardKnowledgeIndex(db);
      createKnowledgeTables(db);
      if (paused) writeKnowledgePaused(db, true);
      return;
    }
  }
  createKnowledgeTables(db);
}

function createKnowledgeTables(db: DatabaseSync): void {
  const fresh = !tableExists(db, "project_knowledge_meta");
  // Only effective before the first table exists (or after a VACUUM).
  if (fresh) db.exec(`PRAGMA auto_vacuum = ${AUTO_VACUUM_INCREMENTAL};`);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_knowledge_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_knowledge_files (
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

    CREATE TABLE IF NOT EXISTS project_knowledge_chunks (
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
      embeds INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY(file_id) REFERENCES project_knowledge_files(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_project_knowledge_files_path ON project_knowledge_files(path);
    CREATE INDEX IF NOT EXISTS idx_project_knowledge_chunks_file ON project_knowledge_chunks(file_id);
    CREATE INDEX IF NOT EXISTS idx_project_knowledge_chunks_kind ON project_knowledge_chunks(kind);
  `);
  if (fresh) writeKnowledgeSchemaVersion(db, KNOWLEDGE_SCHEMA_VERSION);
  createEmbeddingsTable(db);
  createTextIndexes(db);
}
