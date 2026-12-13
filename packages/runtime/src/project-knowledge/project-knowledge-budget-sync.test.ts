/**
 * The size budget in a real pass: a stop admits no new file but still
 * re-indexes an indexed one, an embeddings stop pauses the vector backfill
 * until the budget allows it, and the state reaches status and progress.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { FolderIndexProgressTracker } from "./project-knowledge-progress.js";

const provider: EmbeddingProvider = {
  id: "budget-test",
  dimensions: 2,
  isReady: () => true,
  warmup: async () => {},
  embed: async (texts) => texts.map((text) => [text.length, 1])
};

const opened: ProjectKnowledgeIndex[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
});

async function indexFor(embeddingsEnabled: boolean): Promise<ProjectKnowledgeIndex> {
  const index = new ProjectKnowledgeIndex({
    workspaceRoot: await makeTempDir("mokun-budget-ws-"),
    embeddingProvider: provider,
    embeddingsEnabled
  });
  opened.push(index);
  return index;
}

const note = (title: string) =>
  `${title}: Wartungsvertrag Serverraum, Lizenzkosten und Kostenstelle 4711.\n`.repeat(8);

describe("size budget in a sync pass", () => {
  it("refuses a new file at a stop, still re-indexes an indexed one, and admits it again later", async () => {
    const root = await makeTempDir("mokun-budget-folder-");
    const sources = [{ path: root, kind: "document" as const }];
    writeFileSync(path.join(root, "alt.md"), note("Altbestand"));
    const index = await indexFor(false);

    expect((await index.status()).budget).toBeUndefined();
    await index.sync(sources);
    expect((await index.status()).fileCount).toBe(1);
    expect((await index.status()).budget?.level).toBe("ok");

    writeFileSync(path.join(root, "alt.md"), note("Geaendert und laenger als zuvor"));
    writeFileSync(path.join(root, "neu.md"), note("Neuzugang"));
    const progress = new FolderIndexProgressTracker(() => {});
    await index.sync(sources, { progress, sizeBudget: { total: { stopBytes: 1 } } });

    const snapshot = progress.snapshot();
    expect(snapshot.skipped.budgetFiles).toBe(1);
    expect(snapshot.partial.first.join("\n")).toMatch(
      /neu\.md: index size budget reached \(total [\d.]+ MiB of 0 MiB\)/
    );
    expect(snapshot.budget).toMatchObject({ level: "stop", scope: "total", limitBytes: 1 });
    expect(snapshot.searchableFiles).toBe(1);

    expect((await index.status()).fileCount).toBe(1);
    expect((await index.status()).budget).toMatchObject({ level: "stop", admitNewFiles: false });
    expect(await index.searchFts("Geaendert", 5)).not.toHaveLength(0);
    expect(await index.searchFts("Neuzugang", 5)).toHaveLength(0);

    const later = new FolderIndexProgressTracker(() => {});
    await index.sync(sources, { progress: later });
    expect((await index.status()).fileCount).toBe(2);
    expect(later.snapshot().skipped.budgetFiles).toBe(0);
    expect(later.snapshot().budget).toBeNull();
    expect(await index.searchFts("Neuzugang", 5)).not.toHaveLength(0);
  });

  it("pauses the vector backfill at an embeddings stop and resumes once the budget allows", async () => {
    const root = await makeTempDir("mokun-budget-folder-");
    const sources = [{ path: root, kind: "document" as const }];
    for (const name of ["a", "b", "c"]) writeFileSync(path.join(root, `${name}.md`), note(name));
    const index = await indexFor(true);

    const progress = new FolderIndexProgressTracker(() => {});
    await index.sync(sources, { progress, sizeBudget: { embeddings: { stopBytes: 1 } } });
    expect((await index.status()).fileCount).toBe(3);
    expect((await index.storage()).embeddedChunkCount).toBe(0);
    expect(progress.snapshot().budget).toMatchObject({ level: "stop", scope: "embeddings" });
    expect((await index.status()).budget).toMatchObject({
      pauseVectors: true,
      admitNewFiles: true
    });
    expect(await index.searchFts("Wartungsvertrag", 5)).not.toHaveLength(0);

    await index.sync(sources);
    const { chunkCount } = await index.status();
    expect(chunkCount).toBeGreaterThan(0);
    expect((await index.storage()).embeddedChunkCount).toBe(chunkCount);
    expect((await index.status()).budget?.pauseVectors).toBe(false);
  });

  it("pauses vectors at a total stop as well", async () => {
    const root = await makeTempDir("mokun-budget-folder-");
    writeFileSync(path.join(root, "a.md"), note("a"));
    const index = await indexFor(true);
    await index.sync([{ path: root, kind: "document" }], {
      sizeBudget: { total: { stopBytes: 1 } }
    });
    // Nothing was indexed yet, so the total stop refuses the only file.
    expect((await index.status()).fileCount).toBe(0);
    expect((await index.storage()).embeddedChunkCount).toBe(0);
    expect((await index.status()).budget?.pauseVectors).toBe(true);
  });
});
