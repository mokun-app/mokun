import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";

const provider: EmbeddingProvider = {
  id: "prune-test",
  dimensions: 2,
  isReady: () => true,
  warmup: async () => {},
  embed: async (texts) => texts.map(() => [1, 0])
};

async function setup() {
  const base = await makeTempDir("mokun-knowledge-prune-");
  const folders = ["alpha", "beta", "gamma"].map((name) => {
    const dir = path.join(base, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${name}.md`), `# ${name}\n\nThe ${name} ledger entry.\n`);
    writeFileSync(
      path.join(dir, `${name}-more.md`),
      `Second ${name} note about quarterly plans.\n`
    );
    return dir;
  });
  const index = new ProjectKnowledgeIndex({
    workspaceRoot: path.join(base, "workspace"),
    dbPath: path.join(base, "knowledge.db"),
    embeddingProvider: provider,
    embeddingsEnabled: true
  });
  await index.sync(folders.map((dir) => ({ path: dir, kind: "read-only" as const })));
  return { index, folders, dbPath: path.join(base, "knowledge.db") };
}

/** Row counts through the same file the index owns, read-only. */
async function counts(index: ProjectKnowledgeIndex): Promise<{ files: number; chunks: number }> {
  const status = await index.status();
  return { files: status.fileCount, chunks: status.chunkCount };
}

describe("ProjectKnowledgeIndex.pruneOutside", () => {
  it("keeps files under retained roots and drops every other row", async () => {
    const { index, folders } = await setup();
    const before = await counts(index);
    expect(before.files).toBe(6);

    const result = await index.pruneOutside([folders[0]!]);
    expect(result.files).toBe(4);
    expect(result.chunks).toBeGreaterThan(0);
    expect((await counts(index)).files).toBe(2);
    expect((await counts(index)).chunks).toBe(before.chunks - result.chunks);

    expect((await index.searchFts("alpha", 5)).length).toBeGreaterThan(0);
    expect(await index.searchFts("beta", 5)).toEqual([]);
    expect(await index.searchFts("gamma", 5)).toEqual([]);
    await index.close();
  });

  it("leaves no vector, word-FTS or trigram row behind a dropped chunk", async () => {
    const { index, folders, dbPath } = await setup();
    await index.pruneOutside([folders[1]!]);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const count = (table: string): number =>
      (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    const chunks = count("project_knowledge_chunks");
    expect(chunks).toBeGreaterThan(0);
    expect(count("project_knowledge_embeddings")).toBe(chunks);
    expect(count("project_knowledge_fts")).toBe(chunks);
    expect(count("project_knowledge_trigram")).toBe(chunks);
    db.close();
    await index.close();
  });

  it("is a no-op when everything is retained", async () => {
    const { index, folders } = await setup();
    expect(await index.pruneOutside(folders)).toEqual({ files: 0, chunks: 0 });
    expect((await counts(index)).files).toBe(6);
    await index.close();
  });

  it("re-indexes a pruned folder that is attached again", async () => {
    const { index, folders } = await setup();
    await index.pruneOutside([folders[0]!]);
    await index.sync([{ path: folders[2]!, kind: "read-only" }]);
    expect((await index.searchFts("gamma", 5)).length).toBeGreaterThan(0);
    await index.close();
  });
});
