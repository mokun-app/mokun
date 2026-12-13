import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";

const provider: EmbeddingProvider = {
  id: "storage-test",
  dimensions: 2,
  isReady: () => true,
  warmup: async () => {},
  embed: async (texts) => texts.map(() => [1, 0])
};

async function setup(embeddingProvider: EmbeddingProvider = provider) {
  const base = await makeTempDir("mokun-knowledge-storage-");
  const folder = path.join(base, "docs");
  mkdirSync(folder, { recursive: true });
  for (let i = 0; i < 6; i += 1) {
    writeFileSync(
      path.join(folder, `note-${i}.md`),
      `# Note ${i}\n\n${"The quarterly ledger changed again. ".repeat(40)}\n`
    );
  }
  const dbPath = path.join(base, "knowledge.db");
  const open = () =>
    new ProjectKnowledgeIndex({
      workspaceRoot: path.join(base, "workspace"),
      dbPath,
      embeddingProvider,
      embeddingsEnabled: true
    });
  return { folder, dbPath, open };
}

function rowCounts(dbPath: string): Record<string, number> {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const counts: Record<string, number> = {};
  for (const table of [
    "project_knowledge_files",
    "project_knowledge_chunks",
    "project_knowledge_embeddings",
    "project_knowledge_fts",
    "project_knowledge_trigram"
  ]) {
    counts[table] = (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  }
  db.close();
  return counts;
}

describe("ProjectKnowledgeIndex.storage", () => {
  it("reports the bytes on disk and the chunks that have a vector", async () => {
    const { folder, open } = await setup();
    const index = open();
    expect((await index.storage()).embeddedChunkCount).toBe(0);
    await index.sync([{ path: folder, kind: "document" }]);
    const storage = await index.storage();
    expect(storage.storageBytes).toBeGreaterThan(0);
    expect(storage.embeddedChunkCount).toBe((await index.status()).chunkCount);
    expect(index.isEmbeddingsEnabled()).toBe(true);
    await index.close();
  });
});

describe("ProjectKnowledgeIndex.clear", () => {
  it("empties every table including the FTS and trigram rows and gives the space back", async () => {
    const { folder, dbPath, open } = await setup();
    const index = open();
    await index.sync([{ path: folder, kind: "document" }]);
    const before = (await index.storage()).storageBytes;
    expect(rowCounts(dbPath).project_knowledge_trigram).toBeGreaterThan(0);

    await index.clear();

    expect(rowCounts(dbPath)).toEqual({
      project_knowledge_files: 0,
      project_knowledge_chunks: 0,
      project_knowledge_embeddings: 0,
      project_knowledge_fts: 0,
      project_knowledge_trigram: 0
    });
    expect((await index.status()).fileCount).toBe(0);
    expect(await index.searchFts("ledger", 5)).toEqual([]);
    expect(await index.storage()).toEqual({
      storageBytes: expect.any(Number),
      embeddedChunkCount: 0,
      embeddableChunkCount: 0
    });
    expect((await index.storage()).storageBytes).toBeLessThanOrEqual(before);

    await index.sync([{ path: folder, kind: "document" }]);
    expect((await index.status()).fileCount).toBe(6);
    await index.close();
  });

  it("holds when the vector backfill is mid-batch", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let entered: () => void = () => {};
    const inBatch = new Promise<void>((resolve) => (entered = resolve));
    const slow: EmbeddingProvider = {
      ...provider,
      embed: async (texts) => {
        entered();
        await gate;
        return texts.map(() => [1, 0]);
      }
    };
    const { folder, dbPath, open } = await setup(slow);
    const index = open();
    const pass = index.sync([{ path: folder, kind: "document" }], { waitForVectors: false });
    await pass;
    await inBatch;

    await index.clear();
    release();
    await index.vectorsDrained();

    expect(rowCounts(dbPath).project_knowledge_embeddings).toBe(0);
    expect(rowCounts(dbPath).project_knowledge_chunks).toBe(0);
    await index.close();
  });
});

describe("ProjectKnowledgeIndex pause", () => {
  it("survives a reopen and a clear", async () => {
    const { folder, open } = await setup();
    const first = open();
    expect(await first.isPaused()).toBe(false);
    await first.setPaused(true);
    await first.sync([{ path: folder, kind: "document" }]);
    await first.clear();
    await first.close();

    const second = open();
    expect(await second.isPaused()).toBe(true);
    await second.setPaused(false);
    await second.close();
    const third = open();
    expect(await third.isPaused()).toBe(false);
    await third.close();
  });
});
