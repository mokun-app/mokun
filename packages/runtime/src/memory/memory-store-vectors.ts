import type { DatabaseSync } from "node:sqlite";

import { encodeVector } from "../embeddings/vector-codec.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import {
  memoryEmbeddingsNeedMigration,
  migrateMemoryEmbeddings
} from "./memory-store-vector-migration.js";
import { loadLiveVectors, storedVector } from "./memory-store-vector-load.js";
import { MemoryVectorCache } from "./memory-vector-cache.js";

/**
 * The embedding vectors of one memory database: the write path, the paged cold
 * load and the parsed-vector cache. A database that still stores JSON vectors
 * is converted in the background; loads wait for it and stores made meanwhile
 * are held, so callers never see the old shape.
 */
export class MemoryVectors {
  private readonly cache = new MemoryVectorCache();
  /**
   * Commits by other connections (a peer process, a backup restore swapping the
   * file's contents) change `data_version` and never pass through this store's
   * mutators, so the cache is dropped when it moves.
   */
  private dataVersion: number | undefined;
  /** Pending while the conversion runs. */
  private converting: Promise<void> | undefined;
  /** Vectors stored during the conversion (the last store per memory wins). */
  private readonly held = new Map<string, { model: string; vector: number[] }>();
  private readonly closing = new AbortController();

  constructor(private readonly db: DatabaseSync) {
    if (memoryEmbeddingsNeedMigration(db)) this.converting = this.convert();
  }

  /** Settles when the vectors are in the current storage shape. */
  get ready(): Promise<void> {
    return this.converting ?? Promise.resolve();
  }

  /** Drop the cache after a mutation that can touch embedding rows. */
  invalidate(): void {
    this.cache.clear();
  }

  close(): void {
    this.closing.abort();
  }

  store(memoryId: string, model: string, vector: number[]): void {
    if (this.converting) {
      this.held.set(memoryId, { model, vector });
      return;
    }
    const bytes = encodeVector(vector);
    // An empty array binds as NULL, which the column refuses: no vector is no row.
    const write =
      bytes.byteLength === 0
        ? this.db.prepare("DELETE FROM memory_embeddings WHERE memory_id = ?")
        : this.db.prepare(
            `INSERT OR REPLACE INTO memory_embeddings (memory_id, model, dimensions, vector)
             VALUES (?, ?, ?, ?)`
          );
    if (bytes.byteLength === 0) write.run(memoryId);
    else write.run(memoryId, model, vector.length, bytes);
    this.patchCache(memoryId, model, bytes);
  }

  async load(
    model: string,
    workspaceHashes: string[]
  ): Promise<Array<{ memoryId: string; vector: number[] }>> {
    if (workspaceHashes.length === 0) return [];
    if (this.converting) await this.converting;
    this.dropCacheOnForeignWrite();
    const vectors = await this.cache.getOrLoad(
      `${model}|${[...workspaceHashes].sort().join(",")}`,
      model,
      workspaceHashes,
      () => loadLiveVectors(this.db, model, workspaceHashes),
      () => this.dropCacheOnForeignWrite()
    );
    return [...vectors].map(([memoryId, vector]) => ({ memoryId, vector }));
  }

  private async convert(): Promise<void> {
    try {
      await migrateMemoryEmbeddings(this.db, this.closing.signal);
    } catch (error) {
      console.error("[memory] vector migration failed:", unknownErrorMessage(error));
    }
    this.converting = undefined;
    const held = [...this.held];
    this.held.clear();
    if (this.closing.signal.aborted) return;
    for (const [memoryId, { model, vector }] of held) this.store(memoryId, model, vector);
  }

  private dropCacheOnForeignWrite(): void {
    const row = this.db.prepare("PRAGMA data_version").get() as { data_version: number };
    if (this.dataVersion !== row.data_version) {
      this.dataVersion = row.data_version;
      this.cache.clear();
    }
  }

  /** The cache holds what a reload would read: the Float32 values, not the caller's doubles. */
  private patchCache(memoryId: string, model: string, stored: Uint8Array): void {
    if (!this.cache.active) return;
    const owner = this.db
      .prepare("SELECT workspace_hash, state FROM memories WHERE id = ?")
      .get(memoryId) as { workspace_hash: string; state: string } | undefined;
    this.cache.patch(
      memoryId,
      model,
      storedVector(stored),
      owner && { workspaceHash: owner.workspace_hash, state: owner.state }
    );
  }
}
