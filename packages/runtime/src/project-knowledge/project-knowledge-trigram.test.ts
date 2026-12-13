import { mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { initializeProjectKnowledgeSchema } from "./project-knowledge-schema.js";
import { searchTrigram } from "./project-knowledge-trigram-lane.js";

const chunks = { level: "chunks" } as const;

describe("trigram lane over a contentless detail=none index", () => {
  const opened: DatabaseSync[] = [];
  afterEach(() => {
    for (const db of opened.splice(0)) db.close();
  });

  function indexWith(rows: Array<{ title: string; text: string }>): DatabaseSync {
    const db = new DatabaseSync(":memory:");
    opened.push(db);
    initializeProjectKnowledgeSchema(db);
    db.prepare(
      "INSERT INTO project_knowledge_files VALUES ('f', '/vault/a.md', 'a', 'document', 1, 1, 'h', 1, NULL)"
    ).run();
    const insertChunk = db.prepare(
      `INSERT INTO project_knowledge_chunks (file_id, path, title, chunk_index, text, token_estimate, indexed_at)
       VALUES ('f', '/vault/a.md', ?, ?, ?, 1, 1)`
    );
    const insertTrigram = db.prepare(
      "INSERT INTO project_knowledge_trigram (rowid, title, text) VALUES (?, ?, ?)"
    );
    rows.forEach((row, index) => {
      const id = Number(insertChunk.run(row.title, index, row.text).lastInsertRowid);
      insertTrigram.run(id, row.title, row.text);
    });
    return db;
  }

  const found = (db: DatabaseSync, query: string, limit = 10) =>
    searchTrigram(db, query, limit, chunks).map((hit) => hit.chunkIndex);

  it("finds a term inside a compound, an identifier and a differently cased word", () => {
    const db = indexWith([
      { title: "Vertrag", text: "Die Softwarelizenzkosten steigen." },
      { title: "getUserNameById", text: "return users.get(id)" },
      { title: "Technik", text: "Die ÖFFNUNG der Klappe und die Größe des Fachs." },
      { title: "Obst", text: "Äpfel und Birnen." }
    ]);
    expect(found(db, "lizenzkosten")).toEqual([0]);
    expect(found(db, "UserName")).toEqual([1]);
    expect(found(db, "öffnung")).toEqual([2]);
    expect(found(db, "ÖFFNUNG")).toEqual([2]);
    expect(found(db, "GRÖSSE")).toEqual([]);
    expect(found(db, "größe")).toEqual([2]);
    expect(found(db, "äpfel")).toEqual([3]);
  });

  it("finds a term of exactly three characters through its single trigram", () => {
    const db = indexWith([
      { title: "Netz", text: "Das VPN ist aus." },
      { title: "Büro", text: "Kein Zugang." }
    ]);
    expect(found(db, "vpn")).toEqual([0]);
  });

  it("drops chunks that hold a term's trigrams but not the term", () => {
    const db = indexWith([
      { title: "A", text: "Die Kennzahl lautet abcd." },
      { title: "B", text: "Zuerst abc, danach bcd." }
    ]);
    // Chunk 1 contains "abc" and "bcd", so the AND of trigrams selects it.
    const candidates = db
      .prepare(
        `SELECT rowid FROM project_knowledge_trigram WHERE project_knowledge_trigram MATCH '("abc" AND "bcd")'`
      )
      .all();
    expect(candidates).toHaveLength(2);
    expect(found(db, "abcd")).toEqual([0]);
  });

  it("searches a very long identifier by its leading trigrams and still verifies all of it", () => {
    const name = "buildQuarterlyLicenseCostReportForEveryDepartmentInTheCompany";
    const db = indexWith([
      { title: "x", text: `call ${name}()` },
      { title: "y", text: `call ${name.slice(0, 50)}Other()` }
    ]);
    expect(found(db, name)).toEqual([0]);
  });

  it("over-fetches so verified hits still fill the limit", () => {
    const decoys = Array.from({ length: 6 }, (_, i) => ({
      title: `Decoy ${i}`,
      text: `abc ${i} bcd`
    }));
    const real = Array.from({ length: 3 }, (_, i) => ({
      title: `Real ${i}`,
      text: `abcd ${"x ".repeat(50 + i * 30)}`
    }));
    const db = indexWith([...decoys, ...real]);
    expect(found(db, "abcd", 3).sort()).toEqual([6, 7, 8]);
  });

  it("ranks by how often and how densely a chunk holds the term", () => {
    const db = indexWith([
      { title: "Einmal", text: `Eine Lizenzkosten-Zeile. ${"Füllwort ".repeat(60)}` },
      { title: "Dicht", text: "Lizenzkosten, Lizenzkosten und noch einmal Lizenzkosten." },
      { title: "Anders", text: "Wartung und Schulung." },
      { title: "Kurz", text: "Lizenzkosten." }
    ]);
    const hits = searchTrigram(db, "lizenzkosten", 5, chunks);
    expect(hits.map((hit) => hit.chunkIndex)).toEqual([1, 3, 0]);
    expect(hits[0]!.score).toBeGreaterThan(hits[2]!.score);
  });

  it("weighs the rarer of two terms higher and returns nothing without a usable term", () => {
    const db = indexWith([
      { title: "A", text: "Rechnung Rechnung Rechnung" },
      { title: "B", text: "Rechnung mit Skontoabzug" },
      { title: "C", text: "Rechnung Mahnung" },
      { title: "D", text: "Rechnung Angebot" }
    ]);
    expect(searchTrigram(db, "rechnung skontoabzug", 4, chunks)[0]!.chunkIndex).toBe(1);
    expect(searchTrigram(db, "ab", 5, chunks)).toEqual([]);
  });
});

describe("indexing keeps the text indexes in step with the chunks", () => {
  const indexes: ProjectKnowledgeIndex[] = [];
  afterEach(async () => {
    for (const index of indexes.splice(0)) await index.close();
    vi.restoreAllMocks();
  });

  function setup() {
    const root = makeTempDirSync("mokun-pk-reindex-");
    const folder = path.join(root, "Akten");
    mkdirSync(folder);
    const index = new ProjectKnowledgeIndex({
      workspaceRoot: root,
      dbPath: path.join(root, "project-knowledge.db")
    });
    indexes.push(index);
    const db = (index as unknown as { db: DatabaseSync }).db;
    const rowids = (table: string) =>
      (
        db.prepare(`SELECT rowid FROM ${table} ORDER BY rowid`).all() as Array<{ rowid: number }>
      ).map((row) => row.rowid);
    const chunkIds = () =>
      (
        db.prepare("SELECT id FROM project_knowledge_chunks ORDER BY id").all() as Array<{
          id: number;
        }>
      ).map((row) => row.id);
    const sources = [{ path: folder, kind: "read-only" as const }];
    return { folder, index, db, rowids, chunkIds, sources };
  }

  it("leaves no stray rows when a file is read again, changed or removed", async () => {
    const { folder, index, rowids, chunkIds, sources } = setup();
    const file = path.join(folder, "Protokoll.md");
    writeFileSync(file, "# Sitzung\n\nDer Ausschuss beschließt die Softwarelizenzkosten.\n");
    await index.sync(sources);
    const first = chunkIds();
    expect(first.length).toBeGreaterThan(0);
    expect(rowids("project_knowledge_fts")).toEqual(first);
    expect(rowids("project_knowledge_trigram")).toEqual(first);

    writeFileSync(
      file,
      "# Sitzung\n\nDer Ausschuss vertagt die Entscheidung über Rücklagen.\n\nNeuer Absatz.\n"
    );
    await index.sync(sources);
    const second = chunkIds();
    expect(second.some((id) => first.includes(id))).toBe(false);
    expect(rowids("project_knowledge_fts")).toEqual(second);
    expect(rowids("project_knowledge_trigram")).toEqual(second);
    expect(await index.searchFts("Softwarelizenzkosten", 5)).toEqual([]);
    expect((await index.search("Rücklagen", 5)).map((hit) => hit.path)).toEqual([file]);

    unlinkSync(file);
    await index.syncPaths([file], sources);
    expect(chunkIds()).toEqual([]);
    expect(rowids("project_knowledge_fts")).toEqual([]);
    expect(rowids("project_knowledge_trigram")).toEqual([]);
  });

  it("deletes the files a pass no longer finds, and the removed paths, one statement per batch", async () => {
    const { folder, index, db, rowids, sources } = setup();
    const names = ["a.md", "b.md", "c.md", "d.md", "e.md", "f.md"];
    for (const name of names) writeFileSync(path.join(folder, name), `Inhalt ${name}\n`);
    await index.sync(sources);
    const chunkDeletes = () =>
      prepare.mock.calls.filter(([sql]) =>
        String(sql).includes("DELETE FROM project_knowledge_chunks WHERE id IN")
      ).length;
    const prepare = vi.spyOn(db, "prepare");

    for (const name of ["a.md", "b.md", "c.md"]) rmSync(path.join(folder, name));
    await index.sync(sources);
    expect(chunkDeletes()).toBe(1);

    prepare.mockClear();
    for (const name of ["d.md", "e.md"]) rmSync(path.join(folder, name));
    await index.syncPaths([path.join(folder, "d.md"), path.join(folder, "e.md")], sources);
    expect(chunkDeletes()).toBe(1);

    expect(
      (db.prepare("SELECT COUNT(*) AS n FROM project_knowledge_files").get() as { n: number }).n
    ).toBe(1);
    const remaining = (
      db.prepare("SELECT id FROM project_knowledge_chunks ORDER BY id").all() as Array<{
        id: number;
      }>
    ).map((row) => row.id);
    expect(remaining.length).toBeGreaterThan(0);
    expect(rowids("project_knowledge_fts")).toEqual(remaining);
    expect(rowids("project_knowledge_trigram")).toEqual(remaining);
  });
});
