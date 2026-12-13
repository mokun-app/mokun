/**
 * A search is two halves: the store answers a plain-data request with the
 * fused head (`searchCandidates`), the caller embeds the query and reranks
 * (`search`). The composed search must equal the halves run by hand.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import type { KnowledgeCandidateQuery } from "./project-knowledge-index-types.js";
import { clampSearchLimit, embedKnowledgeQuery } from "./project-knowledge-query.js";
import { rerankProjectKnowledgeResults } from "./project-knowledge-rerank.js";

vi.mock("./project-knowledge-rerank.js", () => ({
  rerankProjectKnowledgeResults: vi.fn(async (_query: string, results: unknown[]) => results)
}));

/** Two topics on two axes: sea-themed text and everything else. */
const topicOf = (text: string): number[] => (/ocean|voyage|sea /i.test(text) ? [1, 0] : [0, 1]);

function topicProvider() {
  const embed = vi.fn(async (texts: string[], _kind?: string) => texts.map(topicOf));
  const provider: EmbeddingProvider = {
    id: "topic-test",
    dimensions: 2,
    isReady: () => true,
    warmup: async () => {},
    embed
  };
  return { provider, embed };
}

const opened: ProjectKnowledgeIndex[] = [];
afterEach(async () => {
  vi.mocked(rerankProjectKnowledgeResults).mockClear();
  while (opened.length) await opened.pop()!.close();
});

async function seaIndex(embeddingsEnabled = true) {
  const folder = await makeTempDir("mokun-query-split-");
  writeFileSync(path.join(folder, "logbook.md"), "Ocean voyage of the Heron, nine weeks.\n");
  writeFileSync(path.join(folder, "pantry.md"), "Flour, oats and a jar of marmalade.\n");
  const { provider, embed } = topicProvider();
  const index = new ProjectKnowledgeIndex({
    workspaceRoot: await makeTempDir("mokun-query-split-ws-"),
    embeddingProvider: provider,
    embeddingsEnabled
  });
  opened.push(index);
  await index.sync([{ path: folder, kind: "read-only" }]);
  embed.mockClear();
  return { index, embed, folder };
}

const request = (queryVector: Float32Array | null): KnowledgeCandidateQuery => ({
  query: "sea trip",
  limit: 5,
  options: {},
  head: 5,
  queryVector
});

const names = (hits: Array<{ path: string }>) => hits.map((hit) => path.basename(hit.path));

describe("search split into store half and caller half", () => {
  it("answers a precomputed query vector exactly like a search that embeds the query", async () => {
    const { index, embed } = await seaIndex();
    const viaProvider = await index.search("sea trip", 5);
    expect(names(viaProvider)[0]).toBe("logbook.md");
    expect(embed).toHaveBeenCalledWith(["sea trip"], "query");

    embed.mockClear();
    const precomputed = await index.searchCandidates(request(Float32Array.from([1, 0])));
    expect(precomputed).toEqual(viaProvider);
    expect(embed).not.toHaveBeenCalled();
  });

  it("skips the vector lane for a null vector, so a purely semantic match is not found", async () => {
    const { index } = await seaIndex();
    expect(await index.searchCandidates(request(null))).toEqual([]);
    expect(names(await index.searchCandidates(request(Float32Array.from([1, 0]))))).toContain(
      "logbook.md"
    );
  });

  it("does not embed the query while embeddings are off", async () => {
    const { index, embed } = await seaIndex(false);
    expect(await index.search("sea trip", 5)).toEqual([]);
    expect(embed).not.toHaveBeenCalled();
  });

  it("falls back to the lexical lanes when the query embedding fails", async () => {
    const { index, embed } = await seaIndex();
    embed.mockRejectedValueOnce(new Error("model gone"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(names(await index.search("marmalade", 5))).toEqual(["pantry.md"]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("query embedding failed"));
    warn.mockRestore();
  });

  it("hands the store a request of plain data and sizes the head by whether a reranker runs", async () => {
    const { index } = await seaIndex();
    const spy = vi.spyOn(index, "searchCandidates");

    await index.search("  sea trip ", 2, { level: "chunks", pathPrefixes: ["/x"], rerank: false });
    expect(spy.mock.lastCall?.[0]).toMatchObject({
      query: "sea trip",
      limit: 2,
      head: 2,
      options: { level: "chunks", pathPrefixes: ["/x"] }
    });
    expect(spy.mock.lastCall?.[0].queryVector).toBeInstanceOf(Float32Array);
    expect(() => structuredClone(spy.mock.lastCall?.[0])).not.toThrow();

    index.configure({ embeddingsEnabled: true, reranker: { kind: "local" } });
    await index.search("sea trip", 2);
    expect(spy.mock.lastCall?.[0].head).toBe(12);
  });

  it("returns nothing for a blank query without touching the store or the model", async () => {
    const { index, embed } = await seaIndex();
    const spy = vi.spyOn(index, "searchCandidates");
    expect(await index.search("   ")).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
    expect(embed).not.toHaveBeenCalled();
  });

  it("reranks the head in the composed search, never inside the store half", async () => {
    const { index } = await seaIndex();
    index.configure({ embeddingsEnabled: true, reranker: { kind: "local" } });
    const rerank = vi.mocked(rerankProjectKnowledgeResults);
    rerank.mockImplementationOnce(async (_query, results) => [...results].reverse());

    const head = await index.searchCandidates({ ...request(Float32Array.from([1, 0])), head: 12 });
    expect(rerank).not.toHaveBeenCalled();

    rerank.mockImplementationOnce(async (_query, results) => [...results].reverse());
    const ranked = await index.search("sea trip", 1);
    expect(rerank.mock.lastCall?.[0]).toBe("sea trip");
    expect(rerank.mock.lastCall?.[2]).toEqual({ kind: "local" });
    expect(head.length).toBeGreaterThan(1);
    // The reversed head's first hit is the fused head's last one, cut to the limit.
    expect(ranked).toEqual([head[head.length - 1]]);
  });
});

describe("a search's own reranker", () => {
  it("replaces the index's configured one, or names none", async () => {
    const { index } = await seaIndex();
    const rerank = vi.mocked(rerankProjectKnowledgeResults);

    index.configure({ embeddingsEnabled: true });
    await index.search("sea trip", 1, { reranker: { kind: "local" } });
    expect(rerank.mock.lastCall?.[2]).toEqual({ kind: "local" });

    rerank.mockClear();
    index.configure({ embeddingsEnabled: true, reranker: { kind: "local" } });
    await index.search("sea trip", 1, { reranker: null });
    expect(rerank.mock.lastCall?.[2]).toBeUndefined();

    rerank.mockClear();
    await index.search("sea trip", 1);
    expect(rerank.mock.lastCall?.[2]).toEqual({ kind: "local" });
  });
});

describe("query helpers", () => {
  it("keeps a search between one hit and the cap", () => {
    expect(clampSearchLimit(0)).toBe(1);
    expect(clampSearchLimit(8.9)).toBe(8);
    expect(clampSearchLimit(10_000)).toBeLessThan(10_000);
  });

  it("embeds a query as a vector, or nothing when the model returns no row", async () => {
    const empty = { embed: async () => [[]] };
    expect(await embedKnowledgeQuery(empty, "q")).toBeNull();
    const embedded = await embedKnowledgeQuery({ embed: async () => [[0.5, 0.25]] }, "q");
    expect(embedded).toEqual(Float32Array.from([0.5, 0.25]));
  });
});
