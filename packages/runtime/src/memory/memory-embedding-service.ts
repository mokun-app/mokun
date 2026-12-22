/**
 * Memory embeddings — semantic retrieval for the memory system.
 *
 * Backed by a bundled on-device embedding model (EmbeddingGemma via
 * transformers.js): no endpoint, no API key. The model loads lazily on first
 * real use and runs in a worker thread so UI IPC stays responsive.
 *
 * `setEnabled(false)` kills the semantic half entirely (low-RAM / remote-only
 * machines) — lexical FTS/BM25 still works. Everything is best-effort:
 *  - Saving a memory never waits on (or fails because of) embedding calls.
 *  - Retrieval fuses semantic scores when vectors exist and silently degrades
 *    to lexical while the model is cold, disabled, or warming up.
 */

import type { MemoryRecord } from "./types.js";
import type { MemoryStore } from "./memory-store.js";
import type {
  EmbedOptions,
  EmbeddingKind,
  EmbeddingProvider
} from "../embeddings/embedding-provider.js";
import { cosineSimilarity } from "../embeddings/contrastive-match.js";
import { getLocalEmbeddingProvider } from "../embeddings/local-embedding-provider.js";
import { CooperativeSlice, STEPS_PER_CLOCK_READ } from "../utils/cooperative-slice.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

export interface MemoryEmbeddingStatus {
  enabled: boolean;
  model?: string;
  /** Result of the most recent health check, if one has run. */
  healthy?: boolean;
  error?: string;
  checkedAt?: number;
}

/**
 * Minimum query→document cosine for a semantic hit. Calibrated 2026-10-07
 * against the bundled EmbeddingGemma 2 (q4, asymmetric prompts,
 * `embeddings/calibration/run-threshold-calibration.ts`): true matches
 * scored 0.676–0.870, unrelated query/memory pairs up to 0.709 — at 0.70,
 * 7/8 hits and 1/184 false (EmbeddingGemma-300m at its 0.52: 7/8, 5/184).
 * A floor far below the unrelated band lets EVERY query return its top-K
 * nearest memories — recall("Toukane") surfaced 10 unrelated records and the
 * injector pulled junk into every submit via RRF.
 * @provenance calibrated
 */
export const MIN_SEMANTIC_SIMILARITY = 0.7;

/**
 * Minimum document→document cosine for treating two memories as the same
 * fact (write-time dedup: the new memory is DROPPED and the old one
 * confirmed). Calibrated 2026-10-07 against EmbeddingGemma 2 (q4): paraphrases
 * 0.873–0.966, same-subject facts that change the old one ("moved to
 * Hamburg") 0.784–0.893, different facts 0.604–0.689. A changed fact above
 * this bar would be lost, a paraphrase below it lands in the related band
 * (recency wins) — so the bar sits above every changed fact.
 * @provenance calibrated
 */
export const MEMORY_NEAR_DUPLICATE_SIMILARITY = 0.91;

/**
 * Minimum document→document cosine for "same theme, related facts" — the
 * band between different facts (≤ 0.689) and the near-duplicate bar.
 * Calibrated 2026-10-07 against the bundled EmbeddingGemma 2 (see
 * memory-consolidator.ts, which shares this band). The band says two memories
 * are about the same area and nothing more: a changed version of a fact sits
 * here, and so do two different facts about one subsystem (a project's
 * memories about its scrapers measured 0.76–0.86 against each other). A
 * neighbour in the band is therefore reported, never retired.
 * @provenance calibrated
 */
export const MEMORY_RELATED_SIMILARITY = 0.73;

export class MemoryEmbeddingService {
  private lastHealth: { healthy: boolean; error?: string; checkedAt: number } | null = null;
  private enabled = true;
  private firstUseNotified = false;
  private onFirstModelUse: (() => void) | null = null;

  constructor(
    private readonly store: MemoryStore,
    private readonly provider: EmbeddingProvider = getLocalEmbeddingProvider()
  ) {}

  /** Whether semantic (vector) retrieval / write-side embeds are active. */
  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Kill-switch for on-device embeddings. When false, all semantic paths no-op
   * and callers degrade to lexical FTS — the model is never loaded.
   */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.firstUseNotified = false;
      this.lastHealth = {
        healthy: false,
        error: "semantic memory disabled",
        checkedAt: Date.now()
      };
    }
  }

  /**
   * Fired once after the first successful model use in this process — hosts
   * use this to schedule missing-vector backfill without warming at boot.
   */
  setOnFirstModelUse(callback: (() => void) | null): void {
    this.onFirstModelUse = callback;
  }

  private notifyFirstModelUse(): void {
    if (this.firstUseNotified || !this.onFirstModelUse) return;
    this.firstUseNotified = true;
    try {
      this.onFirstModelUse();
    } catch (error) {
      // host backfill must never break retrieval
      noteSuppressedError("memory-embedding-service.notifyFirstModelUse", error);
    }
  }

  /** The model id used as the per-vector cache key. */
  get model(): string {
    return this.provider.id;
  }

  getStatus(): MemoryEmbeddingStatus {
    return {
      enabled: this.enabled,
      model: this.provider.id,
      ...(this.lastHealth
        ? {
            healthy: this.lastHealth.healthy,
            ...(this.lastHealth.error ? { error: this.lastHealth.error } : {}),
            checkedAt: this.lastHealth.checkedAt
          }
        : {})
    };
  }

  /**
   * Fire-and-forget embedding of freshly saved memories. Never throws and
   * never delays the tool result — a memory without a vector simply scores
   * on the lexical half of hybrid retrieval until backfill catches it.
   */
  scheduleEmbed(records: MemoryRecord[]): void {
    if (!this.enabled || records.length === 0) return;
    void this.embedAndStore(records).catch((error: unknown) => {
      noteSuppressedError("memory-embedding-service.scheduleEmbed", error, "best-effort");
      /* best-effort — backfill will retry later */
    });
  }

  /** Embed records and persist their vectors. */
  async embedAndStore(records: MemoryRecord[]): Promise<number> {
    if (!this.enabled || records.length === 0) return 0;
    const vectors = await this.provider.embed(
      records.map((r) => `${r.topic}\n${r.content}`),
      "document"
    );
    let stored = 0;
    for (let i = 0; i < records.length; i++) {
      const vector = vectors[i];
      if (vector && vector.length > 0) {
        this.store.storeEmbedding(records[i]!.id, this.provider.id, vector);
        stored++;
      }
    }
    if (stored > 0) this.notifyFirstModelUse();
    return stored;
  }

  /**
   * Semantic search: embed the query, cosine-score against stored vectors.
   * Returns memoryId → similarity (0..1-ish), best first, top `limit`.
   */
  async semanticSearch(
    query: string,
    workspaceHashes: string[],
    limit: number = 12
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (!this.enabled || !query.trim() || workspaceHashes.length === 0) return result;

    let queryVector: number[] | undefined;
    try {
      [queryVector] = await this.provider.embed([query], "query");
    } catch {
      return result; // model not ready / failed — degrade to lexical
    }
    if (!queryVector || queryVector.length === 0) return result;
    this.notifyFirstModelUse();

    const stored = await this.store.loadEmbeddingsForWorkspaces(this.provider.id, workspaceHashes);
    const scored = stored
      .map((entry) => ({
        memoryId: entry.memoryId,
        similarity: cosineSimilarity(queryVector, entry.vector)
      }))
      .filter((entry) => entry.similarity >= MIN_SEMANTIC_SIMILARITY)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, limit);

    for (const entry of scored) result.set(entry.memoryId, entry.similarity);
    return result;
  }

  /**
   * Find the most similar EXISTING memory to a prospective new one
   * (document→document comparison, used for write-time dedup). Returns null
   * when the model is unavailable or nothing crosses the near-duplicate bar.
   */
  async findNearDuplicate(
    topic: string,
    content: string,
    workspaceHashes: string[]
  ): Promise<{ memoryId: string; similarity: number } | null> {
    return this.findMostSimilar(topic, content, workspaceHashes, MEMORY_NEAR_DUPLICATE_SIMILARITY);
  }

  /**
   * Find the most similar EXISTING memory in the related band: same theme
   * (≥ {@link MEMORY_RELATED_SIMILARITY}) but NOT a near-duplicate
   * (< {@link MEMORY_NEAR_DUPLICATE_SIMILARITY}); a paraphrase is caught by
   * semantic dedup before this is consulted. Shared document→document
   * machinery with findNearDuplicate; one band check instead of a second
   * comparison path.
   */
  async findRelated(
    topic: string,
    content: string,
    workspaceHashes: string[]
  ): Promise<{ memoryId: string; similarity: number } | null> {
    const best = await this.findMostSimilar(
      topic,
      content,
      workspaceHashes,
      MEMORY_RELATED_SIMILARITY
    );
    if (best && best.similarity >= MEMORY_NEAR_DUPLICATE_SIMILARITY) return null;
    return best;
  }

  /**
   * Stored memories on the same theme as each of `ids` (cosine at or above
   * {@link MEMORY_RELATED_SIMILARITY}), nearest first, at most `perMemory`
   * each. Read from the stored vectors: no model call, so it answers while
   * the model is cold. A memory without a vector has no entry.
   */
  async relatedTo(
    ids: readonly string[],
    workspaceHashes: string[],
    perMemory: number
  ): Promise<Map<string, Array<{ memoryId: string; similarity: number }>>> {
    const related = new Map<string, Array<{ memoryId: string; similarity: number }>>();
    if (!this.enabled || ids.length === 0 || perMemory <= 0) return related;
    const stored = await this.store.loadEmbeddingsForWorkspaces(this.provider.id, workspaceHashes);
    const vectors = new Map(stored.map((entry) => [entry.memoryId, entry.vector]));
    // A whole workspace asked at once is a quadratic scan: it yields between memories.
    const slice = new CooperativeSlice();
    for (const id of ids) {
      if (slice.expired(STEPS_PER_CLOCK_READ)) await slice.yield();
      const own = vectors.get(id);
      if (!own) continue;
      const neighbours = stored
        .filter((entry) => entry.memoryId !== id)
        .map((entry) => ({
          memoryId: entry.memoryId,
          similarity: cosineSimilarity(own, entry.vector)
        }))
        .filter((entry) => entry.similarity >= MEMORY_RELATED_SIMILARITY)
        .sort((x, y) => y.similarity - x.similarity)
        .slice(0, perMemory);
      if (neighbours.length > 0) related.set(id, neighbours);
    }
    return related;
  }

  /** Shared document→document similarity scan above `threshold`. */
  private async findMostSimilar(
    topic: string,
    content: string,
    workspaceHashes: string[],
    threshold: number
  ): Promise<{ memoryId: string; similarity: number } | null> {
    if (!this.enabled) return null;
    try {
      const [vector] = await this.provider.embed([`${topic}\n${content}`], "document");
      if (!vector || vector.length === 0) return null;
      const stored = await this.store.loadEmbeddingsForWorkspaces(
        this.provider.id,
        workspaceHashes
      );
      let best: { memoryId: string; similarity: number } | null = null;
      for (const entry of stored) {
        const similarity = cosineSimilarity(vector, entry.vector);
        if (similarity >= threshold && (!best || similarity > best.similarity)) {
          best = { memoryId: entry.memoryId, similarity };
        }
      }
      return best;
    } catch (error) {
      noteSuppressedError("memory-embedding-service.findMostSimilar", error, "best-effort");
      return null;
    }
  }

  /** Embed memories that are missing vectors (e.g. saved before the model warmed up). */
  async backfillMissing(workspaceHashes: string[], max: number = 200): Promise<number> {
    if (!this.enabled) return 0;
    const missing = this.store.listMemoriesMissingEmbeddings(
      this.provider.id,
      workspaceHashes,
      max
    );
    if (missing.length === 0) return 0;
    return await this.embedAndStore(missing);
  }

  /** Warm up the model and verify it produces vectors. Cached in status for the UI. */
  async healthCheck(): Promise<{ healthy: boolean; error?: string }> {
    if (!this.enabled) {
      const result = { healthy: false as const, error: "semantic memory disabled" };
      this.lastHealth = { ...result, checkedAt: Date.now() };
      return result;
    }
    try {
      const [vector] = await this.provider.embed(["mokun embedding health check"], "document");
      const healthy = !!vector && vector.length > 0;
      const result = healthy
        ? { healthy: true as const }
        : { healthy: false as const, error: "model returned no vector" };
      this.lastHealth = { ...result, checkedAt: Date.now() };
      return result;
    } catch (err) {
      const error = unknownErrorMessage(err, "unknown error");
      this.lastHealth = { healthy: false, error, checkedAt: Date.now() };
      return { healthy: false, error };
    }
  }

  /**
   * Public embedding access for other search features (e.g. session search,
   * MCP tool rerank, contrastive intent). Query rows must pass `"query"` so
   * EmbeddingGemma's asymmetric prompts apply.
   */
  async embed(
    texts: string[],
    kind: EmbeddingKind = "document",
    options?: EmbedOptions
  ): Promise<number[][] | null> {
    if (!this.enabled) return null;
    try {
      const vectors = await this.provider.embed(texts, kind, options);
      if (vectors.some((row) => row.length > 0)) this.notifyFirstModelUse();
      return vectors;
    } catch (error) {
      noteSuppressedError("memory-embedding-service.embed", error, "best-effort");
      return null;
    }
  }
}
