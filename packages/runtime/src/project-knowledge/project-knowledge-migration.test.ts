import { statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { INDEX_VERSION } from "./project-knowledge-helpers.js";
import {
  discardKnowledgeIndex,
  migrateKnowledgeSchemaToV5
} from "./project-knowledge-migration.js";
import { initializeProjectKnowledgeSchema } from "./project-knowledge-schema.js";
import { searchTrigram } from "./project-knowledge-trigram-lane.js";
import { toWordFtsQuery } from "./project-knowledge-search.js";
import type { KnowledgeMigrationProgress } from "./project-knowledge-types.js";
import { decodeVector } from "../embeddings/vector-codec.js";
import {
  fixtureVector,
  legacyTrigramHits,
  legacyWordHits,
  V4_MODEL,
  writeV4Index,
  type V4File
} from "./project-knowledge-v4-fixture.js";

const KNOWN_QUERIES = [
  "Softwarelizenzkosten",
  "lizenzkosten",
  "UserName",
  "getUserNameById",
  "größe",
  "ÖFFNUNG",
  "öffnung",
  "Quartal",
  "Äpfel",
  "2025"
];

function corpus(root: string): V4File[] {
  const filler = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      title: `Protokoll ${i}`,
      text: `Sitzung ${i}: Der Ausschuss prüft Budgetposten ${i * 7} und die Größe der Rücklage. ${"Beschluss ".repeat(40)}`
    }));
  return [
    {
      path: path.join(root, "docs", "Lizenzvertrag.md"),
      chunks: [
        { title: "Lizenzvertrag", text: "Die Softwarelizenzkosten steigen 2025 um zehn Prozent." },
        {
          title: "Schnittstellen",
          text: "Die ÖFFNUNG der Schnittstellen erfolgt im Quartal drei. Größe der Datenbank: 40 GB."
        },
        { title: "Kaputt", text: "Dieser Vektor ist beschädigt.", vector: "[0.5, 0.25" },
        { title: "Leer", text: "Dieser Vektor ist leer.", vector: "[]" },
        { title: "Riesig", text: "Dieser Vektor läuft über.", vector: "[1e60, 1]" }
      ]
    },
    {
      path: path.join(root, "src", "users.ts"),
      chunks: [
        {
          title: "getUserNameById",
          text: "export function getUserNameById(id: string) { return users.get(id)?.name; }"
        },
        { title: "formatName", text: "const displayName = formatName(user);" }
      ]
    },
    {
      path: path.join(root, "notes", "Obst.md"),
      chunks: [{ title: "Obst", text: "Ein Satz über Äpfel und Birnen." }, ...filler(600)]
    }
  ];
}

describe("migrateKnowledgeSchemaToV5", () => {
  const opened: DatabaseSync[] = [];
  afterEach(() => {
    for (const db of opened.splice(0)) db.close();
  });

  function setup(options: { orphans?: boolean } = {}) {
    const root = makeTempDirSync("mokun-pk-migration-");
    const dbPath = path.join(root, "project-knowledge.db");
    const files = corpus(root);
    const ids = writeV4Index(dbPath, root, files, options);
    const db = new DatabaseSync(dbPath);
    opened.push(db);
    return { root, dbPath, db, ids, files };
  }

  const idOf = (db: DatabaseSync, hit: { path: string; chunkIndex: number }): number =>
    (
      db
        .prepare("SELECT id FROM project_knowledge_chunks WHERE path = ? AND chunk_index = ?")
        .get(hit.path, hit.chunkIndex) as { id: number }
    ).id;

  function newHits(db: DatabaseSync, query: string): { word: number[]; trigram: number[] } {
    const sorted = (hits: Array<{ path: string; chunkIndex: number }>) =>
      hits.map((hit) => idOf(db, hit)).sort((a, b) => a - b);
    return {
      word: (
        db
          .prepare(
            "SELECT rowid FROM project_knowledge_fts WHERE project_knowledge_fts MATCH ? ORDER BY rowid"
          )
          .all(toWordFtsQuery(query)) as Array<{ rowid: number }>
      ).map((row) => row.rowid),
      trigram: sorted(searchTrigram(db, query, 10_000, { level: "chunks" }))
    };
  }

  it("keeps chunk ids and returns the same hits for words, compounds, identifiers and non-ASCII terms", () => {
    const { db, root } = setup();
    expect(initializeProjectKnowledgeSchema(db)).toBe("needs-migration");
    const before = KNOWN_QUERIES.map((query) => ({
      query,
      word: legacyWordHits(db, query),
      trigram: legacyTrigramHits(db, query)
    }));
    // The queries are meaningful: each finds something in at least one lane.
    expect(before.every((entry) => entry.word.length + entry.trigram.length > 0)).toBe(true);
    const chunkIds = db.prepare("SELECT id FROM project_knowledge_chunks ORDER BY id").all();

    migrateKnowledgeSchemaToV5(db, root);

    expect(db.prepare("SELECT id FROM project_knowledge_chunks ORDER BY id").all()).toEqual(
      chunkIds
    );
    for (const entry of before) {
      const after = newHits(db, entry.query);
      expect(after.word, `word lane for ${entry.query}`).toEqual(entry.word);
      expect(after.trigram, `trigram lane for ${entry.query}`).toEqual(entry.trigram);
    }
    // Case and compound infix: "lizenzkosten" lives inside "Softwarelizenzkosten".
    expect(newHits(db, "lizenzkosten").trigram).toHaveLength(1);
    expect(newHits(db, "UserName").trigram).toHaveLength(1);
    expect(newHits(db, "ÖFFNUNG").trigram).toEqual(newHits(db, "öffnung").trigram);
  });

  it("stores each vector as the Float32 of its JSON and drops what does not parse", () => {
    const { db, root, ids } = setup();
    const json = new Map(
      (
        db
          .prepare("SELECT chunk_id, vector_json FROM project_knowledge_embeddings")
          .all() as Array<{
          chunk_id: number;
          vector_json: string;
        }>
      ).map((row) => [row.chunk_id, row.vector_json])
    );
    initializeProjectKnowledgeSchema(db);
    migrateKnowledgeSchemaToV5(db, root);

    const rows = db
      .prepare("SELECT chunk_id, model, dimensions, vector FROM project_knowledge_embeddings")
      .all() as Array<{ chunk_id: number; model: string; dimensions: number; vector: Uint8Array }>;
    const broken = new Set([ids[2], ids[3], ids[4]]);
    // The two chunks of `src/users.ts` are source code and keep no vector.
    expect(rows).toHaveLength(ids.length - broken.size - 2);
    for (const row of rows) {
      expect(broken.has(row.chunk_id)).toBe(false);
      expect(row.model).toBe(V4_MODEL);
      const expected = Float32Array.from(JSON.parse(json.get(row.chunk_id)!) as number[]);
      expect(row.dimensions).toBe(expected.length);
      expect(Array.from(new Uint8Array(decodeVector(row.vector)!.buffer))).toEqual(
        Array.from(new Uint8Array(expected.buffer))
      );
    }
    expect(decodeVector(rows[0]!.vector)).toEqual(
      Float32Array.from(fixtureVector(rows[0]!.chunk_id))
    );
  });

  it("removes chunks without a file and vectors without a chunk", () => {
    const { db, root } = setup({ orphans: true });
    initializeProjectKnowledgeSchema(db);
    migrateKnowledgeSchemaToV5(db, root);
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    expect(
      count("SELECT COUNT(*) AS n FROM project_knowledge_chunks WHERE file_id = 'ghost-file'")
    ).toBe(0);
    expect(
      count("SELECT COUNT(*) AS n FROM project_knowledge_embeddings WHERE chunk_id = 99999")
    ).toBe(0);
    expect(
      count(
        "SELECT COUNT(*) AS n FROM project_knowledge_embeddings WHERE chunk_id NOT IN (SELECT id FROM project_knowledge_chunks)"
      )
    ).toBe(0);
    expect(newHits(db, "Geisterchunk").word).toEqual([]);
  });

  it("ends in schema 5 with incremental vacuum, a smaller file and no free pages", () => {
    const { db, dbPath, root } = setup();
    initializeProjectKnowledgeSchema(db);
    const sizeBefore = statSync(dbPath).size;
    const progress: KnowledgeMigrationProgress[] = [];
    migrateKnowledgeSchemaToV5(db, root, (entry) => progress.push(entry));

    const meta = db
      .prepare("SELECT value FROM project_knowledge_meta WHERE key = 'schema_version'")
      .get() as { value: string };
    expect(meta.value).toBe("5");
    expect(db.prepare("PRAGMA auto_vacuum").get()).toEqual({ auto_vacuum: 2 });
    expect(db.prepare("PRAGMA freelist_count").get()).toEqual({ freelist_count: 0 });
    expect(statSync(dbPath).size).toBeLessThan(sizeBefore * 0.7);
    expect(progress.map((entry) => entry.step)).toEqual(
      expect.arrayContaining(["vectors", "text", "compact"])
    );
    const lastText = progress.filter((entry) => entry.step === "text").at(-1)!;
    expect(lastText.done).toBe(lastText.total);
    // The chunk-shape fingerprint is untouched, so no file re-indexes.
    expect(INDEX_VERSION).toBe(5);
    expect(initializeProjectKnowledgeSchema(db)).toBe("ready");
  });

  it("is idempotent", () => {
    const { db, root } = setup();
    initializeProjectKnowledgeSchema(db);
    migrateKnowledgeSchemaToV5(db, root);
    const snapshot = () => ({
      vectors: db
        .prepare("SELECT chunk_id, vector FROM project_knowledge_embeddings ORDER BY chunk_id")
        .all(),
      word: newHits(db, "Quartal"),
      chunks: db.prepare("SELECT COUNT(*) AS n FROM project_knowledge_chunks").get()
    });
    const first = snapshot();
    const progress: KnowledgeMigrationProgress[] = [];
    migrateKnowledgeSchemaToV5(db, root, (entry) => progress.push(entry));
    expect(progress).toEqual([]);
    expect(snapshot()).toEqual(first);
  });

  it.each(["vectors", "text"] as const)("resumes after an interruption in the %s step", (step) => {
    const { db, root } = setup();
    initializeProjectKnowledgeSchema(db);
    const expected = KNOWN_QUERIES.map((query) => legacyTrigramHits(db, query));
    let batches = 0;
    expect(() =>
      migrateKnowledgeSchemaToV5(db, root, (entry) => {
        if (entry.step === step && ++batches === 1) throw new Error("interrupted");
      })
    ).toThrow("interrupted");
    // Not finished: the next open still finds a migration to run.
    expect(initializeProjectKnowledgeSchema(db)).toBe("needs-migration");

    migrateKnowledgeSchemaToV5(db, root);
    expect(initializeProjectKnowledgeSchema(db)).toBe("ready");
    expect(KNOWN_QUERIES.map((query) => newHits(db, query).trigram)).toEqual(expected);
    expect(
      (db.prepare("SELECT COUNT(*) AS n FROM project_knowledge_embeddings").get() as { n: number })
        .n
    ).toBe(
      (
        db.prepare("SELECT COUNT(*) AS n FROM project_knowledge_chunks WHERE embeds = 1").get() as {
          n: number;
        }
      ).n - 3
    );
  });

  it("can be discarded into an empty index of the current shape", () => {
    const { db } = setup();
    initializeProjectKnowledgeSchema(db);
    discardKnowledgeIndex(db);
    expect(initializeProjectKnowledgeSchema(db)).toBe("ready");
    for (const table of ["files", "chunks", "embeddings", "fts", "trigram"]) {
      const row = db.prepare(`SELECT COUNT(*) AS n FROM project_knowledge_${table}`).get() as {
        n: number;
      };
      expect(row.n, table).toBe(0);
    }
    expect(db.prepare("PRAGMA auto_vacuum").get()).toEqual({ auto_vacuum: 2 });
  });
});
