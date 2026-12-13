/**
 * The reranker scores in-process only where no worker entry is built (a
 * source run); a worker that exists but fails keeps the search order and
 * never pulls the model into the calling process.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { RerankScorer } from "./create-local-reranker.js";
import { LocalReranker } from "./local-reranker.js";

function fakeScorer() {
  const scorer: RerankScorer & { disposed: number } = {
    disposed: 0,
    score: async (_query, documents) => documents.map((doc) => doc.length / 100),
    dispose: async () => {
      scorer.disposed++;
    }
  };
  const load = vi.fn(async () => scorer);
  return { scorer, load };
}

const rerankers: LocalReranker[] = [];
function reranker(workerUrl: URL, load: () => Promise<RerankScorer>): LocalReranker {
  const instance = new LocalReranker({ workerUrl, loadInProcess: load });
  rerankers.push(instance);
  return instance;
}

afterEach(async () => {
  await Promise.all(rerankers.splice(0).map((instance) => instance.dispose()));
  vi.restoreAllMocks();
});

describe("LocalReranker without a built worker entry", () => {
  it("scores in-process and loads the model once", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const missing = pathToFileURL(
      path.join(makeTempDirSync("mokun-reranker-"), "reranker-worker.js")
    );
    const { scorer, load } = fakeScorer();
    const instance = reranker(missing, load);

    await expect(instance.rerank("q", ["ab", "abcd"])).resolves.toEqual([0.02, 0.04]);
    await expect(instance.rerank("q", ["abc"])).resolves.toEqual([0.03]);
    expect(load).toHaveBeenCalledTimes(1);

    await instance.dispose();
    expect(scorer.disposed).toBe(1);
  });
});

describe("LocalReranker with a failing worker", () => {
  it("keeps the search order and never loads the model in-process", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const file = path.join(makeTempDirSync("mokun-reranker-"), "reranker-worker.mjs");
    writeFileSync(file, `throw new Error("model runtime missing");\n`);
    const { load } = fakeScorer();
    const instance = reranker(pathToFileURL(file), load);

    await expect(instance.rerank("q", ["ab"])).resolves.toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});
