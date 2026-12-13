export type { EmbedOptions, EmbeddingKind, EmbeddingProvider } from "./embedding-provider.js";
export { LocalEmbeddingProvider, getLocalEmbeddingProvider } from "./local-embedding-provider.js";
export {
  EMBEDDING_POST_USE_BACKFILL_DELAY_MS,
  isSemanticMemoryEnabled,
  resolveEmbeddingDtype,
  type EmbeddingDtype
} from "./embedding-policy.js";
export {
  matchContrastiveIntent,
  cosineSimilarity,
  CONTRASTIVE_MIN_SIMILARITY,
  CONTRASTIVE_MARGIN_OVER_ANTI,
  CONTRASTIVE_MIN_QUERY_CHARS,
  type ContrastiveEmbedFn,
  type ContrastiveLabeledExample,
  type ContrastiveMatchResult
} from "./contrastive-match.js";
