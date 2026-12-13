interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const cache = new Map<string, CacheEntry<unknown>>();

export function getRegistryCache<T>(key: string): T | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return undefined;
  }
  return entry.value as T;
}

export function setRegistryCache<T>(key: string, value: T, ttlMs: number): void {
  cache.delete(key);
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function clearRegistryCache(): void {
  cache.clear();
}
