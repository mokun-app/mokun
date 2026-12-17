import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryStore } from "./memory-store.js";
import { migrateLifecycleState } from "./memory-store-db-init.js";
import { MEMORIES_TABLE_BODY } from "./memory-store-schema.js";

function tempDbPath(): string {
  return join(makeTempDirSync("mokun-mem-init-"), "memories.db");
}

function insertRow(db: DatabaseSync, id: string, confidence: number, state?: string): void {
  const stateColumn = state ? ", state" : "";
  const stateValue = state ? `, '${state}'` : "";
  db.prepare(
    `INSERT INTO memories (id, workspace_hash, session_id, category, topic, content, confidence,
       source, last_validated_at, created_at, tags, session_id_ref${stateColumn})
     VALUES (?, 'ws', 's', 'fact', ?, 'invented content', ?, 'user', 5, 5, '[]', 's'${stateValue})`
  ).run(id, `topic-${id}`, confidence);
}

function columnNames(db: DatabaseSync): string[] {
  return (db.prepare("PRAGMA table_info(memories)").all() as Array<{ name: string }>).map(
    (column) => column.name
  );
}

describe("memory lifecycle migration", () => {
  it("adds both columns and backfills tombstones from the old confidence convention", () => {
    const db = new DatabaseSync(tempDbPath());
    db.exec(`CREATE TABLE memories ${MEMORIES_TABLE_BODY};`);
    insertRow(db, "live", 0.9);
    insertRow(db, "gone", 0);
    migrateLifecycleState(db);

    const rows = db.prepare("SELECT id, state, deleted_at FROM memories ORDER BY id").all();
    expect(rows).toEqual([
      { id: "gone", state: "deleted", deleted_at: 5 },
      { id: "live", state: "live", deleted_at: null }
    ]);
    db.close();
  });

  it("completes a table that an interrupted attempt left with only the state column", () => {
    const db = new DatabaseSync(tempDbPath());
    db.exec(`CREATE TABLE memories ${MEMORIES_TABLE_BODY};`);
    db.exec(
      "ALTER TABLE memories ADD COLUMN state TEXT NOT NULL DEFAULT 'live' CHECK(state IN ('live', 'superseded', 'deleted'));"
    );
    insertRow(db, "kept", 0.9, "deleted");

    migrateLifecycleState(db);

    expect(columnNames(db)).toContain("deleted_at");
    expect(db.prepare("SELECT state FROM memories WHERE id = 'kept'").get()).toEqual({
      state: "deleted"
    });
    db.close();
  });
});

describe("memory table rebuild", () => {
  it("keeps lifecycle state when the category constraint is widened", () => {
    const dbPath = tempDbPath();
    const old = new DatabaseSync(dbPath);
    // A table from before the "preference" category, already carrying lifecycle columns.
    old.exec(`CREATE TABLE memories ${MEMORIES_TABLE_BODY.replace(", 'preference'", "")};`);
    migrateLifecycleState(old);
    insertRow(old, "live", 0.9);
    insertRow(old, "removed", 0.9, "deleted");
    old.prepare("UPDATE memories SET deleted_at = 77 WHERE id = 'removed'").run();
    old.close();

    const store = new MemoryStore({ dbPath });

    expect(store.getById("removed")).toMatchObject({ state: "deleted", deletedAt: 77 });
    expect(store.getById("live")?.state).toBe("live");
    expect(store.list({ workspaceHash: "ws" }).map((record) => record.id)).toEqual(["live"]);
    store.close();
  });
});

describe("memory embeddings table", () => {
  it("drops a table of JSON vectors so the backfill embeds those memories again", async () => {
    const dbPath = tempDbPath();
    const first = new MemoryStore({ dbPath });
    const record = first.create({
      workspaceHash: "ws",
      sessionId: "s",
      category: "fact",
      topic: "t",
      content: "invented content"
    });
    first.close();
    const old = new DatabaseSync(dbPath);
    old.exec("DROP TABLE memory_embeddings;");
    old.exec(
      "CREATE TABLE memory_embeddings (memory_id TEXT PRIMARY KEY, model TEXT NOT NULL, dimensions INTEGER NOT NULL, vector_json TEXT NOT NULL);"
    );
    old.prepare("INSERT INTO memory_embeddings VALUES (?, 'm', 2, '[0.5,0.25]')").run(record.id);
    old.close();

    const store = new MemoryStore({ dbPath });

    expect(store.listMemoriesMissingEmbeddings("m", ["ws"], 10).map((m) => m.id)).toEqual([
      record.id
    ]);
    store.storeEmbedding(record.id, "m", [0.5, 0.25]);
    expect(await store.loadEmbeddingsForWorkspaces("m", ["ws"])).toEqual([
      { memoryId: record.id, vector: [0.5, 0.25] }
    ]);
    store.close();
  });
});
