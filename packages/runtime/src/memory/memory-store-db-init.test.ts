import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryStore } from "./memory-store.js";

function tempDbPath(): string {
  return join(makeTempDirSync("mokun-mem-init-"), "memories.db");
}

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
