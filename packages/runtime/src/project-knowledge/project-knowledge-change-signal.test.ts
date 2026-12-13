import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { ChangeKeyedCache, KnowledgeChangeSignal } from "./project-knowledge-change-signal.js";

const opened: Array<{ close(): void }> = [];
afterEach(() => {
  while (opened.length) opened.pop()!.close();
});

async function openWriter(): Promise<{ db: DatabaseSync; dbPath: string }> {
  const dbPath = path.join(await makeTempDir("mokun-change-signal-"), "knowledge.db");
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT);");
  opened.push(db);
  return { db, dbPath };
}

function watch(dbPath: string): KnowledgeChangeSignal {
  const signal = new KnowledgeChangeSignal(dbPath);
  opened.push(signal);
  return signal;
}

describe("KnowledgeChangeSignal", () => {
  it("moves when the writer commits and stays put for reads, rollbacks and PASSIVE checkpoints", async () => {
    const { db, dbPath } = await openWriter();
    const signal = watch(dbPath);
    const first = signal.token();
    expect(signal.token()).toBe(first);

    db.exec("BEGIN; INSERT INTO notes (body) VALUES ('unfertig'); ROLLBACK;");
    db.prepare("SELECT COUNT(*) FROM notes").get();
    db.exec("PRAGMA wal_checkpoint(PASSIVE)");
    expect(signal.token()).toBe(first);

    db.prepare("INSERT INTO notes (body) VALUES (?)").run("Rechnung 4711");
    const second = signal.token();
    expect(second).not.toBe(first);
    expect(signal.token()).toBe(second);

    const peer = new DatabaseSync(dbPath);
    opened.push(peer);
    peer.prepare("INSERT INTO notes (body) VALUES (?)").run("Angebot 4712");
    expect(signal.token()).not.toBe(second);
  });

  it("reports a change on every call when the database cannot be watched", async () => {
    const dir = await makeTempDir("mokun-change-signal-");
    const signal = watch(path.join(dir, "missing", "knowledge.db"));
    expect(signal.token()).not.toBe(signal.token());
  });
});

describe("ChangeKeyedCache", () => {
  it("computes once per state of the index and per key", async () => {
    const { db, dbPath } = await openWriter();
    const cache = new ChangeKeyedCache<number>(watch(dbPath));
    const compute = vi.fn(
      () => (db.prepare("SELECT COUNT(*) AS n FROM notes").get() as { n: number }).n
    );

    expect(cache.get("all", compute)).toBe(0);
    expect(cache.get("all", compute)).toBe(0);
    expect(compute).toHaveBeenCalledTimes(1);

    db.prepare("INSERT INTO notes (body) VALUES (?)").run("neu");
    expect(cache.get("all", compute)).toBe(1);
    expect(compute).toHaveBeenCalledTimes(2);

    expect(cache.get("other question", compute)).toBe(1);
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it("recomputes every time when changes cannot be seen", async () => {
    const dir = await makeTempDir("mokun-change-signal-");
    const cache = new ChangeKeyedCache<number>(watch(path.join(dir, "missing", "knowledge.db")));
    const compute = vi.fn(() => 1);
    cache.get("all", compute);
    cache.get("all", compute);
    expect(compute).toHaveBeenCalledTimes(2);
  });
});
