/** One cached load: the live vectors of a model across a set of workspaces. */
interface VectorCacheEntry {
  model: string;
  workspaces: ReadonlySet<string>;
  vectors: Map<string, number[]>;
}

/** A memory's workspace and lifecycle state, as `storeEmbedding` finds it. */
export interface VectorOwner {
  workspaceHash: string;
  state: string;
}

/**
 * Parsed-vector cache for semantic retrieval. Every submit re-scores all
 * vectors; without this each pass re-reads and re-decodes every stored vector.
 * The store clears it on any mutation that can touch embedding rows, except a
 * single stored vector, which `patch` applies to the entries it can affect.
 */
export class MemoryVectorCache {
  private readonly entries = new Map<string, VectorCacheEntry>();
  /** Cold loads under way, one per key and epoch: concurrent callers share a load. */
  private readonly loads = new Map<string, Promise<ReadonlyMap<string, number[]>>>();
  /** Bumped by every change; a load that started under an older epoch read a torn table. */
  private epoch = 0;

  /** True while an entry is cached or a load could still cache one. */
  get active(): boolean {
    return this.entries.size > 0 || this.loads.size > 0;
  }

  get(key: string): ReadonlyMap<string, number[]> | undefined {
    return this.entries.get(key)?.vectors;
  }

  set(
    key: string,
    model: string,
    workspaces: readonly string[],
    vectors: Map<string, number[]>
  ): void {
    this.entries.set(key, { model, workspaces: new Set(workspaces), vectors });
  }

  /**
   * The cached vectors of `key`, else the result of `load` (shared by
   * concurrent callers). `settle` runs once the load ends, before the epoch
   * check, so a commit that landed meanwhile keeps the result out of the cache.
   */
  async getOrLoad(
    key: string,
    model: string,
    workspaces: readonly string[],
    load: () => Promise<Map<string, number[]>>,
    settle: () => void
  ): Promise<ReadonlyMap<string, number[]>> {
    const cached = this.get(key);
    if (cached) return cached;
    const epoch = this.epoch;
    const loadKey = `${epoch}|${key}`;
    let pending = this.loads.get(loadKey);
    if (!pending) {
      pending = load()
        .then((vectors) => {
          settle();
          if (this.epoch === epoch) this.set(key, model, workspaces, vectors);
          return vectors;
        })
        .finally(() => this.loads.delete(loadKey));
      this.loads.set(loadKey, pending);
    }
    return pending;
  }

  clear(): void {
    this.epoch++;
    this.entries.clear();
  }

  /**
   * A memory has one embedding row (the model of the last store): entries of
   * other models lose it, entries of its model and workspace gain it.
   */
  patch(
    memoryId: string,
    model: string,
    vector: number[] | null,
    owner: VectorOwner | undefined
  ): void {
    this.epoch++;
    const usable = owner?.state === "live" && vector !== null;
    for (const entry of this.entries.values()) {
      if (usable && entry.model === model && entry.workspaces.has(owner.workspaceHash)) {
        entry.vectors.set(memoryId, vector);
      } else {
        entry.vectors.delete(memoryId);
      }
    }
  }
}
