import { afterEach, describe, expect, it } from "vitest";
import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import {
  provenanceEmbeddingProvider,
  registerProvenanceEmbeddingProvider
} from "./provenance-embedding-provider.js";

const fake = { id: "fake-provider" } as unknown as EmbeddingProvider;

afterEach(() => registerProvenanceEmbeddingProvider(null));

describe("provenanceEmbeddingProvider", () => {
  it("offers no semantic check until the composition root registers a provider", () => {
    expect(provenanceEmbeddingProvider()).toBeUndefined();
  });

  it("resolves the registered factory lazily, on every call", () => {
    let calls = 0;
    registerProvenanceEmbeddingProvider(() => {
      calls += 1;
      return fake;
    });
    expect(calls).toBe(0);
    expect(provenanceEmbeddingProvider()).toBe(fake);
    expect(provenanceEmbeddingProvider()).toBe(fake);
    expect(calls).toBe(2);
  });

  it("clears the registration", () => {
    registerProvenanceEmbeddingProvider(() => fake);
    registerProvenanceEmbeddingProvider(null);
    expect(provenanceEmbeddingProvider()).toBeUndefined();
  });
});
