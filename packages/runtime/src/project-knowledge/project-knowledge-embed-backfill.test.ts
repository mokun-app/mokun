/**
 * Lexical-first indexing with a cross-file vector backfill: a file is
 * searchable before its vectors exist, batches are length-sorted across files
 * (padding is the cost), missing vectors resume without re-reading files, and
 * a row the model cannot embed never stalls the queue.
 */
import { utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { CooperativeSlice } from "../utils/cooperative-slice.js";
import { KnowledgeEmbedBackfill } from "./project-knowledge-embed-backfill.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { FolderIndexProgressTracker } from "./project-knowledge-progress.js";
import { initializeProjectKnowledgeSchema } from "./project-knowledge-schema.js";
import { encodeVector } from "../embeddings/vector-codec.js";

function recordingProvider(
  options: { gate?: Promise<void>; empty?: (text: string) => boolean } = {}
) {
  const batches: string[][] = [];
  const provider: EmbeddingProvider = {
    id: "recording-test",
    dimensions: 2,
    isReady: () => true,
    warmup: async () => {},
    embed: async (texts) => {
      await options.gate;
      batches.push(texts);
      return texts.map((text) => (options.empty?.(text) ? [] : [text.length, 1]));
    }
  };
  return { provider, batches };
}

async function folderWithFiles(count: number): Promise<string> {
  const root = await makeTempDir("mokun-backfill-folder-");
  for (let i = 0; i < count; i++) {
    // Lengths cycle short/long so file order and length order disagree.
    const words = 5 + ((i * 37) % 120);
    writeFileSync(
      path.join(root, `note-${String(i).padStart(3, "0")}.md`),
      `Eintrag ${i} ${"wort ".repeat(words)}\n`
    );
  }
  return root;
}

async function indexFor(
  provider: EmbeddingProvider,
  embeddingsEnabled = true
): Promise<ProjectKnowledgeIndex> {
  return new ProjectKnowledgeIndex({
    workspaceRoot: await makeTempDir("mokun-backfill-ws-"),
    embeddingProvider: provider,
    embeddingsEnabled
  });
}

const vectorCount = (index: ProjectKnowledgeIndex) =>
  (index as unknown as { db: { prepare(sql: string): { get(): { n: number } } } }).db
    .prepare("SELECT COUNT(*) AS n FROM project_knowledge_embeddings")
    .get().n;

describe("vector backfill", () => {
  it("makes files searchable before their vectors exist", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { provider } = recordingProvider({ gate });
    const index = await indexFor(provider);
    const root = await folderWithFiles(5);

    const status = await index.sync([{ path: root, kind: "read-only" }], { waitForVectors: false });
    expect(status.fileCount).toBe(5);
    expect((await index.searchFts("Eintrag", 10)).length).toBeGreaterThan(0);
    expect(vectorCount(index)).toBe(0);

    release();
    await index.vectorsDrained();
    expect(vectorCount(index)).toBe(status.chunkCount);
    await index.close();
  });

  it("batches across files longest-first once reading is done", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { provider, batches } = recordingProvider({ gate });
    const index = await indexFor(provider);
    const root = await folderWithFiles(80);

    // The first model call holds until every file is read (sync returns without
    // waiting for vectors), so later batches see the whole queue.
    await index.sync([{ path: root, kind: "read-only" }], { waitForVectors: false });
    release();
    await index.vectorsDrained();

    expect(batches.length).toBeGreaterThan(2);
    expect(batches.every((batch) => batch.length <= 32)).toBe(true);
    const later = batches
      .slice(1)
      .flat()
      .map((text) => text.length);
    expect(later).toEqual([...later].sort((a, b) => b - a));
    await index.close();
  });

  it("fills vectors for unchanged files without re-reading them", async () => {
    const { provider, batches } = recordingProvider();
    const index = await indexFor(provider, false);
    const root = await folderWithFiles(4);
    const first = await index.sync([{ path: root, kind: "read-only" }]);
    expect(vectorCount(index)).toBe(0);

    index.configure({ embeddingsEnabled: true });
    await index.sync([{ path: root, kind: "read-only" }]);
    expect(vectorCount(index)).toBe(first.chunkCount);
    expect(batches.flat()).toHaveLength(first.chunkCount);
    await index.close();
  });

  it("keeps the vectors of the chunks a re-index did not change", async () => {
    const { provider, batches } = recordingProvider();
    const index = await indexFor(provider);
    const root = await makeTempDir("mokun-carry-folder-");
    const file = path.join(root, "Handbuch.md");
    const sections = (changed?: number) =>
      [1, 2, 3, 4]
        .map((n) => {
          const body = n === changed ? "Neu gefasst" : `Fassung ${n}`;
          return `## Abschnitt ${n}\n\n${body} ${"Satz über Wartung. ".repeat(120)}\n`;
        })
        .join("\n");
    const sources = [{ path: root, kind: "read-only" as const }];
    writeFileSync(file, sections());
    const first = await index.sync(sources);
    expect(first.chunkCount).toBeGreaterThan(3);
    expect(vectorCount(index)).toBe(first.chunkCount);

    // Only the mtime moved: the file is read again, nothing is embedded again.
    batches.length = 0;
    const later = new Date(Date.now() + 60_000);
    utimesSync(file, later, later);
    await index.sync(sources);
    expect(batches.flat()).toEqual([]);
    expect(vectorCount(index)).toBe(first.chunkCount);

    batches.length = 0;
    writeFileSync(file, sections(3));
    const edited = await index.sync(sources);
    const embedded = batches.flat();
    expect(vectorCount(index)).toBe(edited.chunkCount);
    expect(embedded.some((text) => text.includes("Neu gefasst"))).toBe(true);
    expect(embedded.some((text) => text.includes("Fassung 1"))).toBe(false);
    expect(embedded.length).toBeLessThan(edited.chunkCount);
    await index.close();
  });

  it("gives source code no vector, in a folder and in a code workspace", async () => {
    const { provider, batches } = recordingProvider();
    const index = await indexFor(provider);
    const root = await makeTempDir("mokun-embeds-folder-");
    writeFileSync(path.join(root, "Notiz.md"), "Die Wartung der Anlage ist für März geplant.\n");
    writeFileSync(
      path.join(root, "rabatt.py"),
      "def rabatt(betrag):\n    return betrag * 0.9\n\n\ndef porto(gewicht):\n    return 4.5\n"
    );
    writeFileSync(path.join(root, "layout.css"), ".karte { margin: 0 auto; }\n");
    const status = await index.sync([{ path: root, kind: "read-only" }]);
    const embedded = batches.flat();
    expect(embedded.length).toBeGreaterThan(0);
    expect(embedded.every((text) => !/rabatt|karte/.test(text))).toBe(true);
    const storage = await index.storage();
    expect(storage.embeddedChunkCount).toBe(storage.embeddableChunkCount);
    expect(storage.embeddableChunkCount).toBeLessThan(status.chunkCount);
    // Code chunks are still found by words.
    expect((await index.searchFts("rabatt", 5)).length).toBeGreaterThan(0);

    batches.length = 0;
    const code = await makeTempDir("mokun-embeds-code-");
    writeFileSync(
      path.join(code, "kasse.ts"),
      "export function summe(a: number, b: number) { return a + b; }\n"
    );
    writeFileSync(path.join(code, "README.md"), "Kasse für den Hofladen.\n");
    await index.sync([{ path: code, kind: "code" }]);
    expect(batches.flat()).toEqual([]);
    await index.close();
  });

  it("re-embeds for a new model and drops the previous model's vectors", async () => {
    const workspaceRoot = await makeTempDir("mokun-backfill-ws-");
    const root = await folderWithFiles(4);
    const before = new ProjectKnowledgeIndex({
      workspaceRoot,
      embeddingProvider: recordingProvider().provider,
      embeddingsEnabled: true
    });
    const first = await before.sync([{ path: root, kind: "read-only" }]);
    await before.close();

    const next = recordingProvider();
    const after = new ProjectKnowledgeIndex({
      workspaceRoot,
      embeddingProvider: { ...next.provider, id: "recording-test-v2" },
      embeddingsEnabled: true
    });
    await after.sync([{ path: root, kind: "read-only" }]);
    const models = (
      after as unknown as {
        db: { prepare(sql: string): { all(): Array<{ model: string; n: number }> } };
      }
    ).db
      .prepare("SELECT model, COUNT(*) AS n FROM project_knowledge_embeddings GROUP BY model")
      .all();
    expect(models).toEqual([{ model: "recording-test-v2", n: first.chunkCount }]);
    expect(next.batches.flat()).toHaveLength(first.chunkCount);
    await after.close();
  });

  it("reports a remaining queue that drains to exactly zero", async () => {
    const { provider } = recordingProvider();
    const index = await indexFor(provider);
    const root = await folderWithFiles(40);
    const remaining: Array<{ chunks: number; chars: number }> = [];
    const progress = new FolderIndexProgressTracker(() => {});
    progress.embeddingBatchDone = (batch) =>
      void remaining.push({ chunks: batch.remainingChunks, chars: batch.remainingChars });

    await index.sync([{ path: root, kind: "read-only" }], { progress, waitForVectors: true });

    expect(remaining.length).toBeGreaterThan(0);
    expect(remaining.at(-1)).toEqual({ chunks: 0, chars: 0 });
    // Never grows once extraction is over, and ends exactly at zero.
    const tail = remaining.slice(-3);
    expect(tail.map((entry) => entry.chunks)).toEqual(
      [...tail.map((e) => e.chunks)].sort((a, b) => b - a)
    );
    await index.close();
  });

  it("skips a row the model returns no vector for instead of retrying it forever", async () => {
    const { provider } = recordingProvider({ empty: (text) => text.includes("Eintrag 2 ") });
    const index = await indexFor(provider);
    const root = await folderWithFiles(4);
    const status = await index.sync([{ path: root, kind: "read-only" }]);
    // The note's chunk and its file card (whose extract quotes it) both get no vector.
    expect(vectorCount(index)).toBe(status.chunkCount - 2);
    await index.close();
  });
});

describe("vector backfill queue", () => {
  const dbs: DatabaseSync[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const db of dbs.splice(0)) db.close();
  });

  function openDb(): DatabaseSync {
    const db = new DatabaseSync(":memory:");
    dbs.push(db);
    initializeProjectKnowledgeSchema(db);
    return db;
  }

  /** One file with a chunk per entry of `lengths` (the embedded text is `title\ntext`). */
  function addFile(db: DatabaseSync, name: string, lengths: number[]): number[] {
    const id = `f-${name}`;
    db.prepare(
      `INSERT INTO project_knowledge_files (id, path, label, source_kind, size_bytes, mtime_ms, content_hash, indexed_at)
       VALUES (?, ?, ?, 'document', 1, 1, 'h', 1)`
    ).run(id, `/docs/${name}.md`, name);
    const insert = db.prepare(
      `INSERT INTO project_knowledge_chunks (file_id, path, title, chunk_index, text, token_estimate, indexed_at)
       VALUES (?, ?, 't', ?, ?, 1, 1)`
    );
    return lengths.map((length, index) =>
      Number(insert.run(id, `/docs/${name}.md`, index, "x".repeat(length)).lastInsertRowid)
    );
  }

  const lengthOf = (text: string) => text.length - 2;
  const embeddedCount = (db: DatabaseSync, model = "q") =>
    (
      db
        .prepare("SELECT COUNT(*) AS n FROM project_knowledge_embeddings WHERE model = ?")
        .get(model) as { n: number }
    ).n;

  function backfillFor(
    db: DatabaseSync,
    options: {
      priority?: string[];
      /** Replaces the fixed priority: each wait returns the next snapshot. */
      snapshots?: string[][];
      onEmbed?: () => void;
    } = {}
  ) {
    const batches: string[][] = [];
    const provider: EmbeddingProvider = {
      id: "q",
      dimensions: 2,
      isReady: () => true,
      warmup: async () => {},
      embed: async (texts) => {
        batches.push(texts);
        options.onEmbed?.();
        return texts.map((text) => [text.length, 1]);
      }
    };
    const backfill = new KnowledgeEmbedBackfill(db, provider, () => true);
    const snapshots = [...(options.snapshots ?? [])];
    const control = {
      waitIfPaused: async () =>
        new Set(options.snapshots ? (snapshots.shift() ?? []) : (options.priority ?? []))
    };
    const run = async () => {
      backfill.openProducer({ control })();
      await backfill.drained();
    };
    return { backfill, batches, run };
  }

  it("embeds the paths a query touched first, then the rest longest first", async () => {
    const db = openDb();
    addFile(
      db,
      "a",
      Array.from({ length: 60 }, (_, i) => 10 + ((i * 7) % 50))
    );
    const wanted = addFile(db, "b", [5, 90, 30, 70]);
    addFile(
      db,
      "c",
      Array.from({ length: 60 }, (_, i) => 100 + ((i * 11) % 40))
    );
    const { batches, run } = backfillFor(db, { priority: ["/docs/b.md"] });
    await run();

    expect(wanted).toHaveLength(4);
    const order = batches.flat().map(lengthOf);
    expect(order.slice(0, 4)).toEqual([90, 70, 30, 5]);
    const rest = order.slice(4);
    expect(rest).toHaveLength(120);
    expect(rest).toEqual([...rest].sort((a, b) => b - a));
    expect(embeddedCount(db)).toBe(124);
  });

  it("takes the priority snapshot each wait returns, not the one from the pass start", async () => {
    const db = openDb();
    addFile(
      db,
      "a",
      Array.from({ length: 64 }, (_, i) => 100 + i)
    );
    addFile(db, "b", [5, 6, 7]);
    const { batches, run } = backfillFor(db, { snapshots: [[], ["/docs/b.md"]] });
    await run();

    // The first wait named nothing: the longest rows go first. The second named b: its rows lead the next batch.
    expect(batches[0]!.map(lengthOf)).toEqual(Array.from({ length: 32 }, (_, i) => 163 - i));
    expect(batches[1]!.map(lengthOf).slice(0, 3)).toEqual([7, 6, 5]);
    expect(embeddedCount(db)).toBe(67);
  });

  it("does not read the table again when nothing new arrived", async () => {
    const db = openDb();
    addFile(
      db,
      "a",
      Array.from({ length: 300 }, () => 20)
    );
    const { run } = backfillFor(db);
    await run();
    expect(embeddedCount(db)).toBe(300);

    const queueReads: number[] = [];
    const real = db.prepare.bind(db);
    vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
      const statement = real(sql);
      if (!sql.includes("NOT EXISTS")) return statement;
      const all = statement.all.bind(statement);
      return Object.assign(statement, {
        all: (...args: Array<number | string>) => {
          queueReads.push(Number(args[0]));
          return all(...args);
        }
      });
    });
    await run();
    await run();
    expect(queueReads).toEqual([]);

    const [added] = addFile(db, "b", [40]);
    await run();
    // Only the ids after the last chunk the queue had seen are read.
    expect(queueReads).toEqual([added! - 1]);
    expect(embeddedCount(db)).toBe(301);
  });

  it("keeps the remaining totals exact while chunks keep arriving", async () => {
    const db = openDb();
    addFile(
      db,
      "a",
      Array.from({ length: 200 }, () => 30)
    );
    const reports: Array<{ chunks: number; chars: number; left: number }> = [];
    let arrivals = 0;
    const { backfill } = backfillFor(db, {
      onEmbed: () => {
        if (arrivals++ < 4) addFile(db, `late-${arrivals}`, [30, 30, 30]);
        backfill.notify();
      }
    });
    const progress = new FolderIndexProgressTracker(() => {});
    progress.embeddingBatchDone = (batch) =>
      void reports.push({
        chunks: batch.remainingChunks,
        chars: batch.remainingChars,
        left: (
          db
            .prepare(
              `SELECT COUNT(*) AS n FROM project_knowledge_chunks c WHERE NOT EXISTS
               (SELECT 1 FROM project_knowledge_embeddings e WHERE e.chunk_id = c.id AND e.model = 'q')`
            )
            .get() as { n: number }
        ).n
      });
    const closeProducer = backfill.openProducer({ progress });
    closeProducer();
    await backfill.drained();

    expect(reports.length).toBeGreaterThan(4);
    for (const report of reports) {
      expect(report.chunks).toBe(report.left);
      // Equal-length chunks: the mean prices the remainder exactly (`title\ntext` = 32).
      expect(report.chars).toBe(report.left * 32);
    }
    expect(reports.at(-1)).toMatchObject({ chunks: 0, chars: 0 });
  });

  it("drops the stale models' vectors in yielding batches and leaves the current ones", async () => {
    const db = openDb();
    const ids = addFile(
      db,
      "a",
      Array.from({ length: 1300 }, () => 8)
    );
    const insert = db.prepare(
      "INSERT INTO project_knowledge_embeddings (chunk_id, model, dimensions, vector) VALUES (?, ?, 2, ?)"
    );
    ids.forEach((id) => {
      insert.run(id, id % 2 === 0 ? "old-a" : "old-z", encodeVector([1, 1]));
    });
    insert.run(ids[0]!, "q", encodeVector([1, 1]));
    const yields = vi.spyOn(CooperativeSlice.prototype, "yield");
    const { run } = backfillFor(db);
    await run();

    const models = db
      .prepare("SELECT model, COUNT(*) AS n FROM project_knowledge_embeddings GROUP BY model")
      .all();
    expect(models).toEqual([{ model: "q", n: 1300 }]);
    // 1300 stale rows are three batches of at most 500.
    expect(yields.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("runs no delete when no other model is stored", async () => {
    const db = openDb();
    addFile(db, "a", [8, 9]);
    const statements: string[] = [];
    const real = db.prepare.bind(db);
    vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
      statements.push(sql);
      return real(sql);
    });
    const { run } = backfillFor(db);
    await run();
    expect(statements.some((sql) => sql.startsWith("DELETE"))).toBe(false);
    expect(embeddedCount(db)).toBe(2);
  });

  it("reads the queue from its start after a failed run and after the table was emptied", async () => {
    const db = openDb();
    addFile(
      db,
      "a",
      Array.from({ length: 70 }, () => 12)
    );
    let failures = 1;
    const { backfill, run } = backfillFor(db, {
      onEmbed: () => {
        if (failures-- > 0) throw new Error("model crashed");
      }
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await run();
    expect(error).toHaveBeenCalled();
    expect(embeddedCount(db)).toBe(0);
    await run();
    expect(embeddedCount(db)).toBe(70);

    db.exec("DELETE FROM project_knowledge_chunks; DELETE FROM sqlite_sequence");
    addFile(db, "again", [12, 13, 14]);
    backfill.reset();
    await run();
    expect(embeddedCount(db)).toBe(3);
  });
});
