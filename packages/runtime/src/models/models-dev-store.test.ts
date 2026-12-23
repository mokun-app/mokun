import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { configureHuggingFaceModelStore } from "./huggingface-model-store.js";
import {
  cachedHuggingFaceModel,
  primeHuggingFaceModel,
  resetHuggingFaceModelCache
} from "./huggingface-model-identity.js";
import {
  configureModelsDevStore,
  lastModelsDevFile,
  loadModelsDevFile
} from "./models-dev-store.js";

const URL_UNDER_TEST = "https://catalog.example.test/models.json";
const body = { "lab/sample-9b": { limit: { context: 200_000 } } };
const answer = () => vi.fn(async () => new Response(JSON.stringify(body)));

afterEach(() => {
  configureModelsDevStore(undefined);
  configureHuggingFaceModelStore(undefined);
  resetHuggingFaceModelCache();
});

describe("models.dev store", () => {
  it("keeps the fetched file across a restart and asks nobody while it is fresh", async () => {
    const dir = await makeTempDir("models-dev-store");
    configureModelsDevStore(dir);
    await loadModelsDevFile(URL_UNDER_TEST, { fetchImpl: answer() });

    const later = answer();
    await vi.waitFor(() => {
      configureModelsDevStore(dir);
      expect(lastModelsDevFile(URL_UNDER_TEST)).toEqual(body);
    });
    expect((await loadModelsDevFile(URL_UNDER_TEST, { fetchImpl: later })).live).toBe(true);
    expect(later).not.toHaveBeenCalled();
  });

  it("falls back to the stored file when the refresh fails", async () => {
    const dir = await makeTempDir("models-dev-store");
    configureModelsDevStore(dir);
    await loadModelsDevFile(URL_UNDER_TEST, { fetchImpl: answer(), ttlMs: 1_000 });
    const file = await loadModelsDevFile(URL_UNDER_TEST, {
      fetchImpl: vi.fn().mockRejectedValue(new Error("offline")),
      now: () => Date.now() + 60_000
    });
    expect(file).toMatchObject({ body, live: false });
  });
});

describe("Hub card store", () => {
  it("knows a looked-up model after a restart without asking the Hub again", async () => {
    const dir = await makeTempDir("models-hub-store");
    configureHuggingFaceModelStore(dir);
    const hub = vi.fn(async (url: string) =>
      url.includes("/api/models/")
        ? new Response(JSON.stringify({ id: "lab/Sample-9B", gguf: { context_length: 64_000 } }))
        : new Response("", { status: 404 })
    );
    await primeHuggingFaceModel("lab/Sample-9B", hub as unknown as typeof fetch);

    resetHuggingFaceModelCache();
    configureHuggingFaceModelStore(dir);
    expect(cachedHuggingFaceModel("lab/Sample-9B")?.contextTokens).toBe(64_000);
    const again = vi.fn();
    await primeHuggingFaceModel("lab/Sample-9B", again as unknown as typeof fetch);
    expect(again).not.toHaveBeenCalled();
  });
});
