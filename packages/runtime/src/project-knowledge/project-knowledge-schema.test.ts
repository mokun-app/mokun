import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { INDEX_VERSION } from "./project-knowledge-helpers.js";
import {
  initializeProjectKnowledgeSchema,
  KNOWLEDGE_SCHEMA_VERSION,
  readKnowledgeSchemaVersion
} from "./project-knowledge-schema.js";
import { reclaimFreePages } from "./project-knowledge-storage.js";
import { encodeVector } from "../embeddings/vector-codec.js";
import { writeV4Index } from "./project-knowledge-v4-fixture.js";

describe("project knowledge schema", () => {
  const opened: DatabaseSync[] = [];
  afterEach(() => {
    for (const db of opened.splice(0)) db.close();
  });

  function open(name: string): { db: DatabaseSync; dbPath: string; dir: string } {
    const dir = makeTempDirSync("mokun-pk-schema-");
    const dbPath = path.join(dir, name);
    const db = new DatabaseSync(dbPath);
    opened.push(db);
    return { db, dbPath, dir };
  }

  it("creates a new database in the current shape with incremental vacuum", () => {
    const { db } = open("new.db");
    expect(initializeProjectKnowledgeSchema(db)).toBe("ready");
    expect(readKnowledgeSchemaVersion(db)).toBe(KNOWLEDGE_SCHEMA_VERSION);
    expect(KNOWLEDGE_SCHEMA_VERSION).toBe(5);
    expect(INDEX_VERSION).toBe(5);
    expect(db.prepare("PRAGMA auto_vacuum").get()).toEqual({ auto_vacuum: 2 });
    expect(db.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });

    const columns = (table: string) =>
      (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
        (column) => column.name
      );
    expect(columns("project_knowledge_embeddings")).toEqual([
      "chunk_id",
      "model",
      "dimensions",
      "vector"
    ]);
    expect(columns("project_knowledge_fts")).toEqual(["path", "title", "text"]);
    expect(columns("project_knowledge_trigram")).toEqual(["title", "text"]);
    const index = db
      .prepare("SELECT 1 FROM sqlite_master WHERE name = 'idx_project_knowledge_chunks_path'")
      .get();
    expect(index).toBeUndefined();
  });

  it("opens a current database again as ready and keeps its rows", () => {
    const { db } = open("again.db");
    initializeProjectKnowledgeSchema(db);
    db.prepare(
      "INSERT INTO project_knowledge_files VALUES ('f', '/a.md', 'a', 'document', 1, 1, 'h', 1, NULL)"
    ).run();
    expect(initializeProjectKnowledgeSchema(db)).toBe("ready");
    expect(db.prepare("SELECT COUNT(*) AS n FROM project_knowledge_files").get()).toEqual({ n: 1 });
  });

  it("marks the chunks of source files written before `embeds` existed and drops their vectors", () => {
    const { db } = open("before-embeds.db");
    initializeProjectKnowledgeSchema(db);
    // The shape a database had before the column: drop it again.
    db.exec("ALTER TABLE project_knowledge_chunks DROP COLUMN embeds");
    const file = db.prepare(
      "INSERT INTO project_knowledge_files VALUES (?, ?, ?, ?, 1, 1, 'h', 1, NULL)"
    );
    file.run("doc", "/w/Notiz.md", "Notiz.md", "read-only");
    file.run("py", "/w/rabatt.py", "rabatt.py", "read-only");
    file.run("ts", "/w/kasse.md", "kasse.md", "code");
    const chunk = db.prepare(
      "INSERT INTO project_knowledge_chunks (file_id, path, title, chunk_index, text, token_estimate, indexed_at) VALUES (?, ?, 't', 0, 'x', 1, 1)"
    );
    const vector = db.prepare("INSERT INTO project_knowledge_embeddings VALUES (?, 'm', 2, ?)");
    for (const [id, filePath] of [
      ["doc", "/w/Notiz.md"],
      ["py", "/w/rabatt.py"],
      ["ts", "/w/kasse.md"]
    ] as const) {
      const chunkId = Number(chunk.run(id, filePath).lastInsertRowid);
      vector.run(chunkId, encodeVector([1, 0]));
    }

    expect(initializeProjectKnowledgeSchema(db)).toBe("ready");
    const rows = db
      .prepare(
        `SELECT c.file_id AS file, c.embeds, (SELECT COUNT(*) FROM project_knowledge_embeddings e WHERE e.chunk_id = c.id) AS vectors
         FROM project_knowledge_chunks c ORDER BY c.file_id`
      )
      .all();
    expect(rows).toEqual([
      { file: "doc", embeds: 1, vectors: 1 },
      { file: "py", embeds: 0, vectors: 0 },
      { file: "ts", embeds: 0, vectors: 0 }
    ]);
  });

  it("reports an older database as needing migration and leaves its tables alone", () => {
    const { db, dbPath, dir } = open("old.db");
    db.close();
    opened.pop();
    writeV4Index(dbPath, dir, [
      { path: path.join(dir, "a.md"), chunks: [{ title: "a", text: "x" }] }
    ]);
    const old = new DatabaseSync(dbPath);
    opened.push(old);
    expect(initializeProjectKnowledgeSchema(old)).toBe("needs-migration");
    const embeddings = old
      .prepare("PRAGMA table_info(project_knowledge_embeddings)")
      .all() as Array<{
      name: string;
    }>;
    expect(embeddings.map((column) => column.name)).toContain("vector_json");
    expect(readKnowledgeSchemaVersion(old)).toBe(4);
  });

  it("gives deleted pages back to the file once enough are free", () => {
    const { db } = open("reclaim.db");
    initializeProjectKnowledgeSchema(db);
    db.prepare(
      "INSERT INTO project_knowledge_files VALUES ('f', '/a.md', 'a', 'document', 1, 1, 'h', 1, NULL)"
    ).run();
    const insertChunk = db.prepare(
      `INSERT INTO project_knowledge_chunks (file_id, path, title, chunk_index, text, token_estimate, indexed_at)
       VALUES ('f', '/a.md', 't', ?, 'x', 1, 1)`
    );
    const insertVector = db.prepare(
      "INSERT INTO project_knowledge_embeddings VALUES (?, 'm', 1024, ?)"
    );
    const blob = encodeVector(new Float32Array(1024).fill(0.5));
    db.exec("BEGIN");
    for (let i = 0; i < 3_000; i++) {
      insertVector.run(Number(insertChunk.run(i).lastInsertRowid), blob);
    }
    db.exec("COMMIT");
    const pages = () =>
      (db.prepare("PRAGMA page_count").get() as { page_count: number }).page_count;
    const free = () =>
      (db.prepare("PRAGMA freelist_count").get() as { freelist_count: number }).freelist_count;

    reclaimFreePages(db);
    expect(free()).toBe(0);
    const grown = pages();

    db.exec("DELETE FROM project_knowledge_chunks");
    expect(free()).toBeGreaterThan(2_048);
    reclaimFreePages(db);
    expect(free()).toBeLessThan(2_048);
    expect(pages()).toBeLessThan(grown);
  });
});
