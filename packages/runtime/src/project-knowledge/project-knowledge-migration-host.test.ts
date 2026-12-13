import { mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { INDEX_VERSION } from "./project-knowledge-helpers.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import {
  startKnowledgeMigration,
  type KnowledgeMigrationJob,
  type KnowledgeMigrationStrategies
} from "./project-knowledge-migration-host.js";
import { readKnowledgeSchemaVersion } from "./project-knowledge-schema.js";
import { V4_MODEL, writeV4Index } from "./project-knowledge-v4-fixture.js";

function strategies(overrides: Partial<KnowledgeMigrationStrategies> = {}) {
  const calls: string[] = [];
  const stub: KnowledgeMigrationStrategies = {
    spawnWorker: () => {
      calls.push("worker");
      return { done: Promise.resolve(), cancel: () => calls.push("cancel") };
    },
    inProcess: () => void calls.push("in-process"),
    discard: () => void calls.push("discard"),
    ...overrides
  };
  return { calls, stub };
}

const job = {
  db: {} as DatabaseSync,
  dbPath: "x.db",
  workspaceRoot: "/ws"
} as KnowledgeMigrationJob;

describe("startKnowledgeMigration", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is done when the worker is", async () => {
    const { calls, stub } = strategies();
    await startKnowledgeMigration(job, stub).done;
    expect(calls).toEqual(["worker"]);
  });

  it("runs in-process when no worker can be started", async () => {
    const { calls, stub } = strategies({ spawnWorker: () => null });
    await startKnowledgeMigration(job, stub).done;
    expect(calls).toEqual(["in-process"]);
  });

  it("retries in-process after a failed worker", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { calls, stub } = strategies({
      spawnWorker: () => ({ done: Promise.reject(new Error("out of memory")), cancel: () => {} })
    });
    await startKnowledgeMigration(job, stub).done;
    expect(calls).toEqual(["in-process"]);
    expect(error.mock.calls[0]?.[0]).toContain("out of memory");
  });

  it("rebuilds the index when the in-process run fails too", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { calls, stub } = strategies({
      spawnWorker: () => null,
      inProcess: () => {
        throw new Error("database disk image is malformed");
      }
    });
    await startKnowledgeMigration(job, stub).done;
    expect(calls).toEqual(["discard"]);
    expect(error.mock.calls[0]?.[0]).toContain("rebuilding");
  });

  it("does nothing further once cancelled", async () => {
    const { calls, stub } = strategies({
      spawnWorker: () => ({ done: new Promise<void>(() => {}), cancel: () => calls.push("cancel") })
    });
    const running = startKnowledgeMigration(job, stub);
    await Promise.resolve();
    await Promise.resolve();
    running.cancel();
    expect(calls).toEqual(["cancel"]);
  });
});

describe("an index opened on a schema v4 database", () => {
  const indexes: ProjectKnowledgeIndex[] = [];
  afterEach(async () => {
    for (const index of indexes.splice(0)) await index.close();
  });

  function recordingProvider() {
    const embedded: string[] = [];
    const provider: EmbeddingProvider = {
      id: V4_MODEL,
      dimensions: 8,
      isReady: () => true,
      warmup: async () => {},
      embed: async (texts, kind) => {
        if (kind === "document") embedded.push(...texts);
        return texts.map(() => [1, 0, 0, 0, 0, 0, 0, 0]);
      }
    };
    return { provider, embedded };
  }

  function legacyFolder() {
    const root = makeTempDirSync("mokun-pk-v4-open-");
    const folder = path.join(root, "Vertraege");
    mkdirSync(folder);
    const files = ["Lizenz.md", "Wartung.md"].map((name) => {
      const file = path.join(folder, name);
      writeFileSync(file, `Inhalt von ${name}\n`);
      const stat = statSync(file);
      return { file, hash: `v${INDEX_VERSION}:${Math.round(stat.mtimeMs)}:${stat.size}` };
    });
    const dbPath = path.join(root, "project-knowledge.db");
    const ids = writeV4Index(dbPath, root, [
      {
        path: files[0]!.file,
        contentHash: files[0]!.hash,
        chunks: [{ title: "Lizenz", text: "Die Softwarelizenzkosten werden jährlich angepasst." }]
      },
      {
        path: files[1]!.file,
        contentHash: files[1]!.hash,
        chunks: [
          { title: "Wartung", text: "Wartungsfenster sind sonntags." },
          { title: "Kaputt", text: "Der Vektor dieses Abschnitts ist beschädigt.", vector: "[0.1," }
        ]
      }
    ]);
    return { root, folder, dbPath, ids };
  }

  it("answers status at once, searches after the migration and re-reads nothing", async () => {
    const { root, folder, dbPath, ids } = legacyFolder();
    const { provider, embedded } = recordingProvider();
    const index = new ProjectKnowledgeIndex({
      workspaceRoot: root,
      dbPath,
      embeddingProvider: provider,
      embeddingsEnabled: true
    });
    indexes.push(index);

    expect((await index.status()).chunkCount).toBe(ids.length);
    await index.whenReady();

    const hits = await index.search("lizenzkosten", 5);
    expect(path.basename(hits[0]!.path)).toBe("Lizenz.md");
    expect((await index.searchFts("Wartungsfenster", 5)).map((hit) => hit.title)).toEqual([
      "Wartung"
    ]);

    const status = await index.sync([{ path: folder, kind: "read-only" }]);
    expect(status.chunkCount).toBe(ids.length);
    const db = (index as unknown as { db: DatabaseSync }).db;
    expect(db.prepare("SELECT id FROM project_knowledge_chunks ORDER BY id").all()).toEqual(
      ids.map((id) => ({ id }))
    );
    // Only the chunk whose stored vector was unreadable is embedded again.
    expect(embedded).toEqual(["Kaputt\nDer Vektor dieses Abschnitts ist beschädigt."]);
  });

  it("is emptied into the current schema by clear(), even while it is still migrating", async () => {
    const { root, dbPath } = legacyFolder();
    const index = new ProjectKnowledgeIndex({ workspaceRoot: root, dbPath });
    indexes.push(index);
    await index.setPaused(true);
    await index.clear();
    await index.whenReady();

    const db = (index as unknown as { db: DatabaseSync }).db;
    expect((await index.status()).chunkCount).toBe(0);
    expect(await index.isPaused()).toBe(true);
    expect(readKnowledgeSchemaVersion(db)).toBe(5);
    expect(db.prepare("PRAGMA auto_vacuum").get()).toEqual({ auto_vacuum: 2 });
    expect(await index.search("Softwarelizenzkosten", 3)).toEqual([]);
  });

  it("opens a fresh database without any migration", async () => {
    const root = makeTempDirSync("mokun-pk-fresh-");
    const index = new ProjectKnowledgeIndex({
      workspaceRoot: root,
      dbPath: path.join(root, "fresh.db")
    });
    indexes.push(index);
    expect((index as unknown as { migration: unknown }).migration).toBeNull();
    await index.whenReady();
    expect(await index.search("nichts", 3)).toEqual([]);
  });
});
