import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  KnowledgeCheckpointWorker,
  spawnCheckpointWorker,
  type CheckpointWorkerRun
} from "./project-knowledge-checkpoint-host.js";
import { startCheckpointLoop } from "./project-knowledge-checkpoint-worker.js";
import type { KnowledgeFamilyBytes } from "./project-knowledge-types.js";

const FAMILIES: KnowledgeFamilyBytes = {
  embeddings: 400,
  chunks: 300,
  wordFts: 200,
  trigram: 100,
  files: 10,
  other: 1
};

const DEFAULT_AUTO_CHECKPOINT = 1000;
const SYNCHRONOUS_FULL = 2;
const SYNCHRONOUS_NORMAL = 1;

const opened: DatabaseSync[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.close();
  vi.restoreAllMocks();
});

async function openDb(): Promise<{ db: DatabaseSync; dbPath: string }> {
  const dbPath = path.join(await makeTempDir("mokun-checkpoint-"), "knowledge.db");
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE blobs (id INTEGER PRIMARY KEY, body BLOB);");
  opened.push(db);
  return { db, dbPath };
}

function pragma(db: DatabaseSync, name: string): number {
  const row = db.prepare(`PRAGMA ${name}`).get() as Record<string, number>;
  return Number(Object.values(row)[0]);
}

function settings(db: DatabaseSync) {
  return {
    autoCheckpoint: pragma(db, "wal_autocheckpoint"),
    synchronous: pragma(db, "synchronous"),
    journalSizeLimit: pragma(db, "journal_size_limit")
  };
}

/** A worker the test controls: it boots, answers and dies when told to. */
function fakeRun() {
  let boot!: { ok(): void; fail(error: Error): void };
  let leave!: () => void;
  const terminate = vi.fn();
  const run: CheckpointWorkerRun = {
    ready: new Promise<void>((resolve, reject) => {
      boot = { ok: resolve, fail: reject };
    }),
    exited: new Promise<void>((resolve) => {
      leave = resolve;
    }),
    terminate,
    readFamilies: async () => FAMILIES
  };
  return { run, boot, leave, terminate };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("KnowledgeCheckpointWorker", () => {
  it("turns auto-checkpointing off once the worker is ready and restores the settings on stop", async () => {
    const { db, dbPath } = await openDb();
    const before = settings(db);
    expect(before).toMatchObject({
      autoCheckpoint: DEFAULT_AUTO_CHECKPOINT,
      synchronous: SYNCHRONOUS_FULL
    });
    const worker = fakeRun();
    const checkpoint = new KnowledgeCheckpointWorker(db, dbPath, { spawn: () => worker.run });

    checkpoint.start();
    expect(settings(db)).toEqual(before);
    expect(checkpoint.active).toBe(false);

    worker.boot.ok();
    await settle();
    expect(checkpoint.active).toBe(true);
    expect(settings(db)).toEqual({
      autoCheckpoint: 0,
      synchronous: SYNCHRONOUS_NORMAL,
      journalSizeLimit: 64 * 1024 * 1024
    });

    checkpoint.stop();
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(checkpoint.active).toBe(false);
    expect(settings(db)).toEqual(before);
  });

  it("keeps the connection's own checkpoints when no worker can be started", async () => {
    const { db, dbPath } = await openDb();
    const before = settings(db);
    const checkpoint = new KnowledgeCheckpointWorker(db, dbPath, { spawn: () => null });

    checkpoint.start();
    await settle();

    expect(checkpoint.active).toBe(false);
    expect(checkpoint.readFamilies()).toBeNull();
    expect(settings(db)).toEqual(before);
  });

  it("falls back to the source run's own checkpoints: no worker entry is built next to the sources", async () => {
    const { db, dbPath } = await openDb();
    const before = settings(db);
    const checkpoint = new KnowledgeCheckpointWorker(db, dbPath);
    checkpoint.start();
    await settle();
    expect(checkpoint.active).toBe(false);
    expect(settings(db)).toEqual(before);
  });

  it("returns to the connection's own checkpoints when the worker dies", async () => {
    const { db, dbPath } = await openDb();
    const before = settings(db);
    const worker = fakeRun();
    const checkpoint = new KnowledgeCheckpointWorker(db, dbPath, { spawn: () => worker.run });
    checkpoint.start();
    worker.boot.ok();
    await settle();
    expect(settings(db).autoCheckpoint).toBe(0);

    worker.leave();
    await settle();

    expect(checkpoint.active).toBe(false);
    expect(settings(db)).toEqual(before);
    expect(checkpoint.readFamilies()).toBeNull();
  });

  it("changes nothing when the worker cannot boot", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { db, dbPath } = await openDb();
    const before = settings(db);
    const worker = fakeRun();
    const checkpoint = new KnowledgeCheckpointWorker(db, dbPath, { spawn: () => worker.run });
    checkpoint.start();

    worker.boot.fail(new Error("unable to open database file"));
    await settle();

    expect(settings(db)).toEqual(before);
    expect(checkpoint.active).toBe(false);
    expect(error.mock.calls[0]?.[0]).toContain("unable to open database file");
  });

  it("can start again after a stop, never after close", async () => {
    const { db, dbPath } = await openDb();
    const spawn = vi.fn(() => fakeRun().run);
    const checkpoint = new KnowledgeCheckpointWorker(db, dbPath, { spawn });

    checkpoint.start();
    checkpoint.start();
    expect(spawn).toHaveBeenCalledTimes(1);

    checkpoint.stop();
    checkpoint.start();
    expect(spawn).toHaveBeenCalledTimes(2);

    checkpoint.close();
    checkpoint.start();
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it("reads the family sizes on the worker while one runs", async () => {
    const { db, dbPath } = await openDb();
    const worker = fakeRun();
    const checkpoint = new KnowledgeCheckpointWorker(db, dbPath, { spawn: () => worker.run });
    checkpoint.start();
    await expect(checkpoint.readFamilies()).resolves.toEqual(FAMILIES);
  });

  it("survives its connection being closed first", async () => {
    const { db, dbPath } = await openDb();
    const worker = fakeRun();
    const checkpoint = new KnowledgeCheckpointWorker(db, dbPath, { spawn: () => worker.run });
    checkpoint.start();
    worker.boot.ok();
    await settle();

    db.close();
    opened.pop();
    expect(() => checkpoint.close()).not.toThrow();
  });
});

describe("checkpoint loop", () => {
  it("copies the WAL into the file on its own connection while a writer commits without checkpointing", async () => {
    const { db, dbPath } = await openDb();
    db.exec("PRAGMA wal_autocheckpoint = 0");
    const checkpointer = new DatabaseSync(dbPath);
    opened.push(checkpointer);
    const insert = db.prepare("INSERT INTO blobs (body) VALUES (?)");
    const dbBytes = () => statSync(dbPath).size;
    const walBytes = () => statSync(`${dbPath}-wal`).size;

    const startedAt = dbBytes();
    for (let i = 0; i < 300; i += 1) insert.run(Buffer.alloc(4096, i % 251));
    expect(walBytes()).toBeGreaterThan(1024 * 1024);
    expect(dbBytes()).toBe(startedAt);

    const stop = startCheckpointLoop(checkpointer, { active: 5, idle: 20 });
    try {
      for (let i = 0; i < 100 && dbBytes() < 1024 * 1024; i += 1) {
        insert.run(Buffer.alloc(4096, i % 251));
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    } finally {
      stop();
    }
    // The main file only grows by a checkpoint, and the writer never ran one.
    expect(dbBytes()).toBeGreaterThan(1024 * 1024);
  });
});

const BUILT_WORKER = new URL(
  "../../dist/project-knowledge/project-knowledge-checkpoint-worker.js",
  import.meta.url
);

describe.skipIf(!existsSync(BUILT_WORKER))("built checkpoint worker", () => {
  it("checkpoints beside a writer, answers family reads and hands the settings back on stop", async () => {
    const { db, dbPath } = await openDb();
    db.exec("CREATE TABLE project_knowledge_chunks (id INTEGER PRIMARY KEY, text TEXT)");
    const before = settings(db);
    const checkpoint = new KnowledgeCheckpointWorker(db, dbPath, {
      spawn: (target) => spawnCheckpointWorker(target, BUILT_WORKER)
    });
    checkpoint.start();
    const dbBytes = () => statSync(dbPath).size;
    try {
      for (let i = 0; i < 200 && !checkpoint.active; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(checkpoint.active).toBe(true);
      expect(pragma(db, "wal_autocheckpoint")).toBe(0);

      const insert = db.prepare("INSERT INTO blobs (body) VALUES (?)");
      const startedAt = dbBytes();
      for (let i = 0; i < 100 && dbBytes() <= startedAt; i += 1) {
        for (let row = 0; row < 40; row += 1) insert.run(Buffer.alloc(4096, row));
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(dbBytes()).toBeGreaterThan(startedAt);

      const families = await checkpoint.readFamilies();
      expect(families?.chunks).toBeGreaterThan(0);
      expect(families?.other).toBeGreaterThan(0);
    } finally {
      checkpoint.close();
    }
    expect(settings(db)).toEqual(before);
  });
});
