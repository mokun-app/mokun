import { afterEach, describe, expect, it, vi } from "vitest";

import { RERANK_MAX_CANDIDATES, RERANK_SEARCH_DEADLINE_MS } from "../embeddings/reranker-policy.js";
import { failOpenBounds } from "../utils/deadline.js";
import { opClass, resolveDeadline } from "../utils/learned-deadline.js";
import { rerankProjectKnowledgeResults } from "./project-knowledge-rerank.js";
import type { ProjectKnowledgeSearchResult } from "./project-knowledge-types.js";

function result(index: number): ProjectKnowledgeSearchResult {
  return {
    text: `passage ${index}`,
    score: 1 - index / 100,
    path: `doc-${index}.md`,
    chunkIndex: 0
  } as ProjectKnowledgeSearchResult;
}

describe("project knowledge rerank — on-device", () => {
  it("rescores only the head and keeps the tail in retrieval order", async () => {
    const results = Array.from({ length: RERANK_MAX_CANDIDATES + 3 }, (_, i) => result(i));
    const rerank = vi.fn(async (_query: string, docs: string[]) => docs.map((_, i) => i / 10));

    const out = await rerankProjectKnowledgeResults("q", results, { kind: "local" }, { rerank });

    expect(rerank).toHaveBeenCalledWith(
      "q",
      results.slice(0, RERANK_MAX_CANDIDATES).map((r) => r.text)
    );
    expect(out[0]?.path).toBe(`doc-${RERANK_MAX_CANDIDATES - 1}.md`);
    expect(out.slice(RERANK_MAX_CANDIDATES).map((r) => r.path)).toEqual(
      results.slice(RERANK_MAX_CANDIDATES).map((r) => r.path)
    );
  });

  it("keeps the search order when the model is unavailable", async () => {
    const results = [result(0), result(1), result(2)];
    const out = await rerankProjectKnowledgeResults(
      "q",
      results,
      { kind: "local" },
      {
        rerank: async () => null
      }
    );
    expect(out).toBe(results);
  });

  describe("deadline", () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("keeps the fused order when the reranker never answers", async () => {
      vi.useFakeTimers();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const results = [result(0), result(1), result(2)];
      const rerank = vi.fn(() => new Promise<number[] | null>(() => undefined));

      const pending = rerankProjectKnowledgeResults("q", results, { kind: "local" }, { rerank });
      await vi.advanceTimersByTimeAsync(RERANK_SEARCH_DEADLINE_MS);

      expect(await pending).toBe(results);
      expect(rerank).toHaveBeenCalledTimes(1);
      expect(
        resolveDeadline(
          opClass("rerank", "project-knowledge"),
          failOpenBounds(RERANK_SEARCH_DEADLINE_MS)
        )
      ).toMatchObject({ ms: 2 * RERANK_SEARCH_DEADLINE_MS, backoff: 1 });
    });
  });

  it("does nothing without a reranker config", async () => {
    const results = [result(0), result(1)];
    const rerank = vi.fn();
    expect(await rerankProjectKnowledgeResults("q", results, undefined, { rerank })).toBe(results);
    expect(rerank).not.toHaveBeenCalled();
  });
});
