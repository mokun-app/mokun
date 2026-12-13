/**
 * A Map that holds at most `capacity` entries: reading or writing a key makes
 * it the newest, and the oldest entry goes when a new key would exceed the
 * bound. Process-wide caches keyed by workspace root, file or call id use it so
 * a long-lived runtime cannot grow them without limit.
 */
export class LruMap<K, V> {
  private readonly entries = new Map<K, V>();

  constructor(
    private readonly capacity: number,
    /** Called with each entry the bound pushes out (not with `delete` / `clear`). */
    private readonly onEvict?: (key: K, value: V) => void
  ) {}

  get size(): number {
    return this.entries.size;
  }

  get(key: K): V | undefined {
    if (!this.entries.has(key)) return undefined;
    const value = this.entries.get(key) as V;
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  /** Reads without making the key the newest. */
  peek(key: K): V | undefined {
    return this.entries.get(key);
  }

  has(key: K): boolean {
    return this.entries.has(key);
  }

  set(key: K, value: V): this {
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.entries().next().value as [K, V];
      this.entries.delete(oldest[0]);
      this.onEvict?.(oldest[0], oldest[1]);
    }
    return this;
  }

  delete(key: K): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  keys(): IterableIterator<K> {
    return this.entries.keys();
  }

  values(): IterableIterator<V> {
    return this.entries.values();
  }
}
