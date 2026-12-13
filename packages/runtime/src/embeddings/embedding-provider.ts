/**
 * Embedding provider abstraction.
 *
 * Mokun embeds text in two contexts: as a *document* (memory content,
 * knowledge chunks stored for later) and as a *query* (the live search
 * string). Asymmetric models such as EmbeddingGemma score noticeably better
 * when each side gets its task-specific prompt, so the contract carries a
 * `kind` hint that providers may use (or ignore).
 *
 * Vectors are keyed in SQLite by `id`, so the id must be stable for a given
 * model + dimensionality. Changing the model id triggers a clean re-embed.
 */

import type { EmbedLane } from "./embed-lane-scheduler.js";

export type EmbeddingKind = "query" | "document";

export interface EmbedOptions {
  /**
   * Scheduling lane, separate from `kind` (which only picks the model prompt).
   * Absent, a query embeds on the interactive lane and a document on the bulk
   * lane. Work a user turn waits on passes "interactive" even for documents
   * (contrastive prototypes, repo-map file docs) so it never queues behind
   * index backfill.
   */
  lane?: EmbedLane;
}

export interface EmbeddingProvider {
  /** Stable identifier used as the per-vector cache key (model column). */
  readonly id: string;
  /** Output dimensionality of the produced vectors. */
  readonly dimensions: number;
  /** True once the underlying model has finished loading at least once. */
  isReady(): boolean;
  /** Embed a batch of texts. Never throws for individual rows — failed rows come back empty. */
  embed(texts: string[], kind?: EmbeddingKind, options?: EmbedOptions): Promise<number[][]>;
  /** Eagerly load the model (optional). Safe to call repeatedly. */
  warmup(): Promise<void>;
}
