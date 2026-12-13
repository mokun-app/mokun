/**
 * Footprint measurement over a real index (today's schema) and a handmade
 * database in the blob-vector / contentless-FTS shape: family bytes cover the
 * file, per-source attribution adds back up to the family totals, and rows
 * that outlived their chunk are counted.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { MAX_DOCUMENT_CHUNKS } from "./project-knowledge-document-chunks.js";
import { measureKnowledgeFootprint } from "./project-knowledge-footprint.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import type { KnowledgeFootprint, ProjectKnowledgeSource } from "./project-knowledge-types.js";

const provider: EmbeddingProvider = {
  id: "footprint-test",
  dimensions: 4,
  isReady: () => true,
  warmup: async () => {},
  embed: async (texts) => texts.map((text) => [text.length, 1, 0, 0])
};

const opened: DatabaseSync[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.close();
});

function open(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  opened.push(db);
  return db;
}

function writeNotes(dir: string, prefix: string, count: number): void {
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < count; i++) {
    const body = `${prefix} Eintrag ${i}: Wartungsvertrag, Lizenzkosten und Größenänderung.\n`;
    writeFileSync(path.join(dir, `${prefix}-${i}.md`), body.repeat(12 + i * 9));
  }
}

let dbPath: string;
let sources: ProjectKnowledgeSource[];

beforeAll(async () => {
  const root = await makeTempDir("mokun-footprint-");
  const docs = path.join(root, "docs");
  const notes = path.join(root, "notes");
  writeNotes(docs, "doc", 4);
  writeNotes(notes, "note", 2);
  sources = [
    { path: docs, kind: "document", label: "Docs" },
    { path: notes, kind: "read-only", label: "Notes" }
  ];
  dbPath = path.join(root, "knowledge.db");
  const index = new ProjectKnowledgeIndex({
    workspaceRoot: root,
    dbPath,
    embeddingProvider: provider,
    embeddingsEnabled: true
  });
  await index.sync(sources);
  await index.close();
}, 60_000);

function measure(configured?: readonly ProjectKnowledgeSource[]): KnowledgeFootprint {
  return measureKnowledgeFootprint(open(dbPath), configured);
}

describe("measureKnowledgeFootprint on a real index", () => {
  it("accounts every used page to a family", () => {
    const db = open(dbPath);
    const pageSize = (db.prepare("PRAGMA page_size").get() as { page_size: number }).page_size;
    const footprint = measureKnowledgeFootprint(db);
    const families = footprint.families!;
    const total = Object.values(families).reduce((sum, bytes) => sum + bytes, 0);

    expect(Math.abs(total - (footprint.fileBytes - footprint.freeBytes))).toBeLessThanOrEqual(
      2 * pageSize
    );
    expect(footprint.schemaVersion).toBeGreaterThan(0);
    for (const family of ["embeddings", "chunks", "wordFts", "trigram", "files"] as const) {
      expect(families[family]).toBeGreaterThan(0);
    }
    expect(footprint.tables!.some((table) => table.name === "project_knowledge_fts_data")).toBe(
      true
    );
    expect(
      footprint.tables!.find((table) => table.name === "idx_project_knowledge_chunks_file")?.family
    ).toBe("chunks");
  });

  it("gives each configured source its own row and splits families exactly", () => {
    const footprint = measure(sources);
    expect(footprint.sources.map((row) => row.label)).toEqual(["Docs", "Notes"]);
    const [docs, notes] = footprint.sources;
    expect(docs!.fileCount).toBe(4);
    expect(notes!.fileCount).toBe(2);
    expect(docs!.embeddedCount).toBe(docs!.chunkCount);
    expect(docs!.textBytes).toBeGreaterThan(notes!.textBytes);
    expect(docs!.bytesPerMbText).toBeGreaterThan(0);
    expect(docs!.bytesPerMbSource).toBeGreaterThan(0);

    for (const family of ["embeddings", "chunks", "wordFts", "trigram"] as const) {
      const sum = footprint.sources.reduce((acc, row) => acc + row.attributedBytes![family], 0);
      expect(sum).toBeCloseTo(footprint.families![family], 3);
    }
  });

  it("groups by kind and label segment when no sources are given", () => {
    const rows = measure().sources;
    expect(rows.map((row) => `${row.kind}:${row.label}`).sort()).toEqual([
      "document:Docs",
      "read-only:Notes"
    ]);
  });

  it("counts UTF-8 bytes, not characters", () => {
    const db = open(dbPath);
    const { chars, bytes } = db
      .prepare(
        `SELECT SUM(length(title) + length(text)) AS chars,
                SUM(length(CAST(title AS BLOB)) + length(CAST(text AS BLOB))) AS bytes
         FROM project_knowledge_chunks`
      )
      .get() as { chars: number; bytes: number };
    const total = measureKnowledgeFootprint(db).sources.reduce(
      (sum, row) => sum + row.textBytes,
      0
    );
    expect(total).toBe(bytes);
    expect(bytes).toBeGreaterThan(chars);
  });

  it("reports no orphans on a clean index and finds the stray rows after damage", () => {
    const clean = measure().orphans;
    expect(Object.values(clean).every((count) => count === 0)).toBe(true);

    const db = open(dbPath);
    db.exec("PRAGMA foreign_keys = OFF");
    // Damage the index the way a writer that bypassed the schema would.
    db.exec("DROP TRIGGER project_knowledge_chunks_text_delete");
    const ids = db.prepare("SELECT id FROM project_knowledge_chunks ORDER BY id LIMIT 3").all() as {
      id: number;
    }[];
    db.prepare("DELETE FROM project_knowledge_chunks WHERE id = ?").run(ids[0]!.id);
    // Both text indexes are keyed by rowid = chunk id. `exec`, because `run()`
    // would read the tombstone rowid this delete leaves behind.
    db.exec(`DELETE FROM project_knowledge_fts WHERE rowid = ${ids[1]!.id}`);
    db.prepare(
      "INSERT INTO project_knowledge_fts (rowid, path, title, text) VALUES (?, ?, ?, ?)"
    ).run(9_999_999, "/gone.md", "gone", "stray");
    db.exec(
      "DELETE FROM project_knowledge_files WHERE id = (SELECT file_id FROM project_knowledge_chunks WHERE id = " +
        ids[2]!.id +
        ")"
    );

    const orphans = measureKnowledgeFootprint(db).orphans;
    expect(orphans.embeddingsWithoutChunk).toBe(1);
    expect(orphans.ftsWithoutChunk).toBe(2);
    expect(orphans.trigramWithoutChunk).toBe(1);
    expect(orphans.chunksWithoutFts).toBe(1);
    expect(orphans.chunksWithoutFile).toBeGreaterThan(0);
  });
});

function handmadeDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  opened.push(db);
  db.exec(`
    CREATE TABLE project_knowledge_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO project_knowledge_meta VALUES ('schema_version', '5');
    CREATE TABLE project_knowledge_files (
      id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, label TEXT NOT NULL, source_kind TEXT NOT NULL,
      size_bytes INTEGER NOT NULL, mtime_ms REAL NOT NULL, content_hash TEXT NOT NULL,
      indexed_at INTEGER NOT NULL, error TEXT
    );
    CREATE TABLE project_knowledge_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, file_id TEXT NOT NULL, path TEXT NOT NULL,
      title TEXT NOT NULL, chunk_index INTEGER NOT NULL, text TEXT NOT NULL,
      token_estimate INTEGER NOT NULL, indexed_at INTEGER NOT NULL, ref TEXT,
      kind TEXT NOT NULL DEFAULT 'chunk'
    );
    CREATE TABLE project_knowledge_embeddings (
      chunk_id INTEGER NOT NULL, model TEXT NOT NULL, dimensions INTEGER NOT NULL,
      vector BLOB NOT NULL, PRIMARY KEY(chunk_id, model)
    );
    CREATE VIRTUAL TABLE project_knowledge_fts USING fts5(
      path, title, text, content = '', contentless_delete = 1
    );
    CREATE VIRTUAL TABLE project_knowledge_trigram USING fts5(
      text, content = '', contentless_delete = 1, tokenize = 'trigram'
    );
  `);
  return db;
}

function addFile(db: DatabaseSync, id: string, label: string, chunks: number): void {
  db.prepare(
    "INSERT INTO project_knowledge_files VALUES (?, ?, ?, 'document', 2048, 0, 'h', 0, NULL)"
  ).run(id, `/vault/${label}`, label);
  const insertChunk = db.prepare(
    "INSERT INTO project_knowledge_chunks (file_id, path, title, chunk_index, text, token_estimate, indexed_at) VALUES (?, ?, ?, ?, ?, 1, 0)"
  );
  const insertVector = db.prepare("INSERT INTO project_knowledge_embeddings VALUES (?, 'm', 4, ?)");
  const insertWord = db.prepare(
    "INSERT INTO project_knowledge_fts (rowid, path, title, text) VALUES (?, ?, ?, ?)"
  );
  const insertTrigram = db.prepare(
    "INSERT INTO project_knowledge_trigram (rowid, text) VALUES (?, ?)"
  );
  db.exec("BEGIN");
  for (let i = 0; i < chunks; i++) {
    const text = `Größe ${i}`;
    const { lastInsertRowid } = insertChunk.run(id, `/vault/${label}`, label, i, text);
    insertVector.run(lastInsertRowid, new Uint8Array(new Float32Array([i, 1, 0, 0]).buffer));
    insertWord.run(lastInsertRowid, `/vault/${label}`, label, text);
    insertTrigram.run(lastInsertRowid, text);
  }
  db.exec("COMMIT");
}

describe("measureKnowledgeFootprint on the blob-vector, contentless-FTS shape", () => {
  it("measures blob vectors, UTF-8 text and the chunk cap, with clean rowid-keyed FTS", () => {
    const db = handmadeDb();
    addFile(db, "f1", "Handbuch/kapitel.md", MAX_DOCUMENT_CHUNKS);
    addFile(db, "f2", "Handbuch/anhang.md", 3);

    const footprint = measureKnowledgeFootprint(db);
    const [row] = footprint.sources;
    expect(footprint.schemaVersion).toBe(5);
    expect(footprint.sources).toHaveLength(1);
    expect(row).toMatchObject({
      label: "Handbuch",
      fileCount: 2,
      chunkCount: MAX_DOCUMENT_CHUNKS + 3,
      embeddedCount: MAX_DOCUMENT_CHUNKS + 3,
      filesAtChunkCap: 1,
      vectorBytes: (MAX_DOCUMENT_CHUNKS + 3) * 16
    });
    // "Größe N" is two bytes longer than its character count; the title adds its own bytes.
    const sample = db
      .prepare(
        "SELECT SUM(length(CAST(text AS BLOB)) + length(CAST(title AS BLOB))) AS n FROM project_knowledge_chunks"
      )
      .get() as { n: number };
    expect(row!.textBytes).toBe(sample.n);
    expect(footprint.families!.wordFts).toBeGreaterThan(0);
    expect(footprint.families!.trigram).toBeGreaterThan(0);
    expect(footprint.families!.embeddings).toBeGreaterThan(0);
    expect(Object.values(footprint.orphans).every((count) => count === 0)).toBe(true);
  });

  it("finds stray and missing rowid-keyed FTS rows", () => {
    const db = handmadeDb();
    addFile(db, "f1", "Handbuch/kapitel.md", 5);
    db.prepare(
      "INSERT INTO project_knowledge_fts (rowid, path, title, text) VALUES (777, 'x', 'x', 'x')"
    ).run();
    db.prepare("INSERT INTO project_knowledge_trigram (rowid, text) VALUES (778, 'abc')").run();
    db.prepare("DELETE FROM project_knowledge_fts WHERE rowid = 2").run();
    db.prepare("DELETE FROM project_knowledge_embeddings WHERE chunk_id = 3").run();
    db.exec("PRAGMA foreign_keys = OFF");
    db.prepare("DELETE FROM project_knowledge_chunks WHERE id = 4").run();

    const orphans = measureKnowledgeFootprint(db).orphans;
    expect(orphans).toMatchObject({
      embeddingsWithoutChunk: 1,
      chunksWithoutFile: 0,
      chunksWithoutFts: 1,
      ftsWithoutChunk: 2,
      trigramWithoutChunk: 2
    });
  });

  it("returns null families without throwing when dbstat is unavailable", () => {
    const db = handmadeDb();
    addFile(db, "f1", "Handbuch/kapitel.md", 2);
    const failing = {
      prepare: (sql: string) => {
        if (sql.includes("dbstat")) throw new Error("no such table: dbstat");
        return db.prepare(sql);
      }
    } as unknown as DatabaseSync;
    const footprint = measureKnowledgeFootprint(failing);
    expect(footprint.families).toBeNull();
    expect(footprint.tables).toBeNull();
    expect(footprint.sources[0]!.attributedBytes).toBeNull();
    expect(footprint.sources[0]!.bytesPerMbText).toBeNull();
  });
});
