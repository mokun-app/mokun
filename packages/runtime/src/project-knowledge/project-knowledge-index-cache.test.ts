/**
 * What a status read costs once nothing changed: the counts, the per-source
 * breakdown and the embedded-chunk count are answered from a cache that any
 * commit to the index file — a sync of this process included — invalidates.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { summarizeKnowledgeSources } from "./project-knowledge-source-status.js";

const provider: EmbeddingProvider = {
  id: "cache-test",
  dimensions: 2,
  isReady: () => true,
  warmup: async () => {},
  embed: async (texts) => texts.map((text) => [text.length, 1])
};

const opened: Array<{ close(): void | Promise<void> }> = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
});

const note = (title: string) =>
  `${title}: Wartungsvertrag Serverraum, Kostenstelle 4711.\n`.repeat(6);

async function fixture() {
  const folder = await makeTempDir("mokun-cache-folder-");
  mkdirSync(path.join(folder, "Rechnungen"));
  writeFileSync(path.join(folder, "alt.md"), note("Altbestand"));
  writeFileSync(path.join(folder, "Rechnungen", "r1.md"), note("Rechnung eins"));
  const dbPath = path.join(await makeTempDir("mokun-cache-db-"), "knowledge.db");
  const index = new ProjectKnowledgeIndex({
    workspaceRoot: await makeTempDir("mokun-cache-ws-"),
    dbPath,
    embeddingProvider: provider,
    embeddingsEnabled: true
  });
  opened.push(index);
  const sources = [
    { path: folder, label: "Ordner", kind: "document" as const },
    { path: path.join(folder, "Rechnungen"), label: "Rechnungen", kind: "read-only" as const }
  ];
  return { folder, dbPath, index, sources };
}

describe("cached index status", () => {
  it("answers the source breakdown from the cache until a write, and the answer matches a fresh scan", async () => {
    const { folder, dbPath, index, sources } = await fixture();
    await index.sync(sources);

    const first = await index.sourceStatus(sources);
    expect(await index.sourceStatus(sources)).toBe(first);
    expect(first.sources.map((source) => source.fileCount)).toEqual([1, 1]);

    writeFileSync(path.join(folder, "neu.md"), note("Neuzugang"));
    writeFileSync(path.join(folder, "Rechnungen", "r2.md"), note("Rechnung zwei"));
    await index.syncPaths(
      [path.join(folder, "neu.md"), path.join(folder, "Rechnungen", "r2.md")],
      sources
    );

    const second = await index.sourceStatus(sources);
    expect(second).not.toBe(first);
    expect(second.sources.map((source) => source.fileCount)).toEqual([2, 2]);
    const fresh = new DatabaseSync(dbPath, { readOnly: true });
    opened.push(fresh);
    expect(second).toEqual(summarizeKnowledgeSources(fresh, sources));
    expect(await index.sourceStatus(sources)).toBe(second);
  });

  it("keys the breakdown by the sources asked about", async () => {
    const { folder, index, sources } = await fixture();
    await index.sync(sources);
    const both = await index.sourceStatus(sources);
    const one = await index.sourceStatus([sources[0]!]);
    expect(one).not.toBe(both);
    expect(one.sources).toHaveLength(1);
    expect(one.sources[0]!.fileCount).toBe(2);
    expect(await index.sourceStatus([{ path: folder, label: "Ordner", kind: "document" }])).toBe(
      one
    );
  });

  it("counts files, chunks and vectors after every pass, and after the index is cleared", async () => {
    const { folder, index, sources } = await fixture();
    expect(await index.status()).toMatchObject({
      fileCount: 0,
      chunkCount: 0,
      lastIndexedAt: null
    });
    expect((await index.storage()).embeddedChunkCount).toBe(0);

    await index.sync(sources);
    const status = await index.status();
    expect(status.fileCount).toBe(2);
    expect(status.chunkCount).toBeGreaterThan(0);
    expect((await index.storage()).embeddedChunkCount).toBe(status.chunkCount);

    writeFileSync(path.join(folder, "kaputt.pdf"), "kein PDF");
    await index.sync(sources);
    expect((await index.status()).lastError).toMatch(/kaputt\.pdf|PDF|pdf/);

    await index.clear();
    expect(await index.status()).toMatchObject({ fileCount: 0, chunkCount: 0 });
    expect((await index.storage()).embeddedChunkCount).toBe(0);
    expect((await index.sourceStatus(sources)).sources.map((source) => source.fileCount)).toEqual([
      0, 0
    ]);
  });
});
