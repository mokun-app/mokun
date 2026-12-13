import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { initializeProjectKnowledgeSchema } from "./project-knowledge-schema.js";
import { MAX_SOURCE_ERRORS, summarizeKnowledgeSources } from "./project-knowledge-source-status.js";

const ROOT = path.resolve("/fixture");
const DOCS = path.join(ROOT, "docs");
const FOLDER = path.join(ROOT, "docs", "Rechnungen");
const GONE = path.resolve("/elsewhere");

function seed(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  initializeProjectKnowledgeSchema(db);
  let n = 0;
  const file = (
    filePath: string,
    indexedAt: number,
    chunks: number,
    error: string | null = null
  ) => {
    const id = `f${n++}`;
    db.prepare(
      `INSERT INTO project_knowledge_files (id, path, label, source_kind, size_bytes, mtime_ms, content_hash, indexed_at, error)
       VALUES (?, ?, ?, 'document', 1, 1, 'h', ?, ?)`
    ).run(id, filePath, path.basename(filePath), indexedAt, error);
    for (let i = 0; i < chunks; i++) {
      db.prepare(
        `INSERT INTO project_knowledge_chunks (file_id, path, title, chunk_index, text, token_estimate, indexed_at)
         VALUES (?, ?, 't', ?, 'x', 1, ?)`
      ).run(id, filePath, i, indexedAt);
    }
  };
  file(path.join(DOCS, "a.md"), 100, 2);
  file(path.join(DOCS, "b.pdf"), 300, 3);
  file(path.join(FOLDER, "r1.pdf"), 200, 4);
  file(
    path.join(FOLDER, "kaputt.docx"),
    400,
    0,
    "Document content does not match its .docx file type."
  );
  file(path.join(GONE, "alt.md"), 50, 1);
  return db;
}

describe("summarizeKnowledgeSources", () => {
  it("attributes each file to its most specific source and names failed files", () => {
    const breakdown = summarizeKnowledgeSources(seed(), [
      { path: DOCS, label: "Docs", kind: "document" },
      { path: FOLDER, kind: "read-only" }
    ]);

    expect(breakdown.sources).toEqual([
      {
        path: DOCS,
        label: "Docs",
        kind: "document",
        fileCount: 2,
        chunkCount: 5,
        lastIndexedAt: 300,
        errorCount: 0,
        errors: []
      },
      {
        path: FOLDER,
        label: "Rechnungen",
        kind: "read-only",
        fileCount: 1,
        chunkCount: 4,
        lastIndexedAt: 200,
        errorCount: 1,
        errors: [
          {
            path: path.join(FOLDER, "kaputt.docx"),
            error: "Document content does not match its .docx file type."
          }
        ]
      }
    ]);
    // A folder no live chat has open any more stays searchable — and listed.
    expect(breakdown.other).toEqual({
      fileCount: 1,
      chunkCount: 1,
      lastIndexedAt: 50,
      errorCount: 0,
      errors: []
    });
  });

  it("lets a single file be a source of its own, ahead of the folder around it", () => {
    const only = path.join(DOCS, "b.pdf");
    const breakdown = summarizeKnowledgeSources(seed(), [
      { path: DOCS, label: "Docs", kind: "document" },
      { path: only, kind: "read-only" }
    ]);
    expect(
      breakdown.sources.map((source) => [source.label, source.fileCount, source.chunkCount])
    ).toEqual([
      ["Docs", 2, 6],
      ["b.pdf", 1, 3]
    ]);
    expect(breakdown.other?.fileCount).toBe(1);
  });

  it("gives a file in a directory with dot segments the owner of its resolved folder", () => {
    const db = seed();
    db.prepare(
      `INSERT INTO project_knowledge_files (id, path, label, source_kind, size_bytes, mtime_ms, content_hash, indexed_at, error)
       VALUES ('dots', ?, 'x', 'document', 1, 1, 'h', 10, NULL)`
    ).run(`${DOCS}${path.sep}sub${path.sep}..${path.sep}c.md`);
    const breakdown = summarizeKnowledgeSources(db, [{ path: DOCS, kind: "document" }]);
    expect(breakdown.sources[0]!.fileCount).toBe(4);
  });

  it("lists a source once and caps the named errors, newest first", () => {
    const db = new DatabaseSync(":memory:");
    initializeProjectKnowledgeSchema(db);
    for (let i = 0; i < MAX_SOURCE_ERRORS + 2; i++) {
      db.prepare(
        `INSERT INTO project_knowledge_files (id, path, label, source_kind, size_bytes, mtime_ms, content_hash, indexed_at, error)
         VALUES (?, ?, 'x', 'document', 1, 1, 'h', ?, 'unreadable')`
      ).run(`e${i}`, path.join(DOCS, `e${i}.pdf`), i);
    }
    const breakdown = summarizeKnowledgeSources(db, [
      { path: DOCS, kind: "document" },
      { path: `${DOCS}/`, kind: "document" }
    ]);

    expect(breakdown.sources).toHaveLength(1);
    expect(breakdown.sources[0]!.errorCount).toBe(MAX_SOURCE_ERRORS + 2);
    expect(breakdown.sources[0]!.errors.map((e) => path.basename(e.path))).toEqual(
      Array.from({ length: MAX_SOURCE_ERRORS }, (_, i) => `e${MAX_SOURCE_ERRORS + 1 - i}.pdf`)
    );
    expect(breakdown.other).toBeNull();
  });
});
