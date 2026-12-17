import type { DatabaseSync } from "node:sqlite";

import { encodeVector } from "../embeddings/vector-codec.js";
import { loadLiveVectors, storedVector } from "./memory-store-vector-load.js";
import { MemoryVectorCache } from "./memory-vector-cache.js";

/**
 * The embedding vectors of one memory database: the write path, the paged cold
 * load and the parsed-vector cache.
 */
export class MemoryVectors {
  private readonly cache = new MemoryVectorCache();
  /**
   * Commits by other connections (a peer process, a backup restore swapping the
   * file's contents) change `data_version` and never pass through this store's
   * mutators, so the cache is dropped when it moves.
   */
  private dataVersion: number | undefined;

  constructor(private readonly db: DatabaseSync) {}

  /** Drop the cache after a mutation that can touch embedding rows. */
  invalidate(): void {
    this.cache.clear();
  }

  store(memoryId: string, model: string, vector: number[]): void {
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
