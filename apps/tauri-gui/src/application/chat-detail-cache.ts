/**
 * Passive connection/session-scoped detail cache.
 *
 * Extracted from `chat-store.ts` to hold the module-size target. No
 * notifications, no fetching — the store orchestrates validation and fetch
 * calls, this cache owns keying, caps, in-flight sharing, and invalidation.
 * Key layout: `connectionId \n kind \n sessionId \n id`.
 */

export class DetailCache {
  private readonly entries = new Map<string, unknown>();
  private readonly pending = new Map<string, Promise<unknown | null>>();

  constructor(private readonly maxEntries: number) {}

  static key(connectionId: string, kind: string, sessionId: string, id: string): string {
    return `${connectionId}\n${kind}\n${sessionId}\n${id}`;
  }

  static sessionOf(key: string): string {
    return key.split("\n")[2] ?? "";
  }

  get(key: string): unknown | undefined {
    return this.entries.get(key);
  }

  pendingFor(key: string): Promise<unknown | null> | undefined {
    return this.pending.get(key);
  }

  track(key: string, task: Promise<unknown | null>): void {
    this.pending.set(key, task);
  }

  untrack(key: string): void {
    this.pending.delete(key);
  }

  store(key: string, value: unknown): void {
    this.entries.set(key, value);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
  }

  invalidateSession(sessionId: string | null | undefined): void {
    if (sessionId === null || sessionId === undefined) {
      this.clear();
      return;
    }
    for (const key of [...this.entries.keys()]) {
      if (DetailCache.sessionOf(key) === sessionId) this.entries.delete(key);
    }
    for (const key of [...this.pending.keys()]) {
      if (DetailCache.sessionOf(key) === sessionId) this.pending.delete(key);
    }
  }

  clear(): void {
    this.entries.clear();
    this.pending.clear();
  }

  size(): number {
    return this.entries.size;
  }
}
