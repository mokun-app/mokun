import { describe, expect, it } from "vitest";

import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import { boostRankedFilesWithSemantic, MAX_CACHED_DOCUMENT_VECTORS } from "./semantic-rank.js";

function provider(id: string, documentBatches: number[]): EmbeddingProvider {
  return {
    id,
    dimensions: 2,
    isReady: () => true,
    warmup: async () => undefined,
    embed: async (texts, kind) => {
      if (kind === "document") documentBatches.push(texts.length);
      return texts.map(() => [1, 0]);
    }
  };
}

function ranked(prefix: string, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    relPath: `src/${prefix}-${i}.ts`,
    fileRank: 1,
    symbols: []
  }));
}

const boost = (embedder: EmbeddingProvider, files: ReturnType<typeof ranked>) =>
  boostRankedFilesWithSemantic({
    rankedFiles: files,
    indexedFiles: {},
    userMessage: "rename the invoice exporter",
    provider: embedder
  });

describe("semantic document vector cache", () => {
  it("serves a repeated request from the cache", async () => {
    const batches: number[] = [];
    const embedder = provider("fixture-repeat", batches);
    const files = ranked("repeat", 5);
    await boost(embedder, files);
    await boost(embedder, files);
    expect(batches).toEqual([5]);
  });

  it("lets the oldest vectors go once the bound is exceeded", async () => {
    const batches: number[] = [];
    const embedder = provider("fixture-bound", batches);
    const requests = Math.ceil(MAX_CACHED_DOCUMENT_VECTORS / 120) + 2;
    for (let i = 0; i < requests; i += 1) await boost(embedder, ranked(`wave${i}`, 120));
    batches.length = 0;

    await boost(embedder, ranked("wave0", 120));
    expect(batches).toEqual([120]);

    batches.length = 0;
    await boost(embedder, ranked(`wave${requests - 1}`, 120));
    expect(batches).toEqual([]);
  });
});
