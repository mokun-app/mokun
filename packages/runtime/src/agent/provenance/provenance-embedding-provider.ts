/**
 * The provenance plane's embedding provider.
 *
 * The semantic overlap check (`semantic-provenance.ts`) and the repo map's
 * semantic boost need the bundled local EmbeddingGemma — the same shared
 * instance every other embedding caller uses, never a second model. The
 * composition root registers it; a process that registers nothing (a unit
 * test, a tool that never boots the runtime) gets no semantic check, only the
 * lexical one.
 */

import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";

let registered: (() => EmbeddingProvider) | null = null;

/** Registers (or, with `null`, clears) the lazy factory the semantic checks resolve. */
export function registerProvenanceEmbeddingProvider(
  factory: (() => EmbeddingProvider) | null
): void {
  registered = factory;
}

export function provenanceEmbeddingProvider(): EmbeddingProvider | undefined {
  return registered?.();
}
