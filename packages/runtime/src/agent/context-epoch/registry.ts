import type { ContextSource, ContextSourceKey } from "./types.js";

/**
 * Ordered ContextSource producers. Duplicate keys fail at registration so the
 * ambient composition cannot silently fork.
 */
export class ContextSourceRegistry {
  private readonly sources: ContextSource<unknown>[] = [];
  private readonly byKey = new Map<ContextSourceKey, ContextSource<unknown>>();

  register<T>(source: ContextSource<T>): this {
    if (this.byKey.has(source.key)) {
      throw new Error(`ContextSourceRegistry: duplicate key "${source.key}"`);
    }
    // Sources are invariant in T; registration erases to unknown for ordered combine.
    const entry = source as ContextSource<unknown>;
    this.byKey.set(source.key, entry);
    this.sources.push(entry);
    return this;
  }

  has(key: ContextSourceKey): boolean {
    return this.byKey.has(key);
  }

  get(key: ContextSourceKey): ContextSource<unknown> | undefined {
    return this.byKey.get(key);
  }

  /** Registration order — deterministic combine for baseline + notices. */
  ordered(): readonly ContextSource<unknown>[] {
    return this.sources;
  }

  keys(): ContextSourceKey[] {
    return this.sources.map((source) => source.key);
  }
}

export function createContextSourceRegistry(
  // Heterogeneous sources erase T at the registry boundary.

  sources: ReadonlyArray<ContextSource<any>> = []
): ContextSourceRegistry {
  const registry = new ContextSourceRegistry();
  for (const source of sources) {
    registry.register(source);
  }
  return registry;
}
