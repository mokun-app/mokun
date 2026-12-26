import { restoreSessionMessages } from "./session-restore.js";
import { migrateTurnPresentations } from "../agent/presentation/turn-presentation-migrate.js";
import type { StoreMessage } from "../contracts/store-message.js";
import type { SessionData } from "./session-store.js";

// A held transcript is an object graph several times its stored size: a chat above the
// entry limit is parsed again when it is next read, never pinned in memory while idle.
// @provenance cap
const CACHE_ENTRY_LIMIT = 4;
// @provenance cap
const PARSED_CACHE_ENTRY_BYTES = 8 * 1024 * 1024;
// @provenance cap
const PARSED_CACHE_TOTAL_BYTES = 16 * 1024 * 1024;
// @provenance cap
const RESTORED_CACHE_ENTRY_BYTES = 32 * 1024 * 1024;
// @provenance cap
const RESTORED_CACHE_TOTAL_BYTES = 48 * 1024 * 1024;

/** A row's identity for cache purposes: revision + persisted size. */
export interface SessionVersion {
  signature: string;
  bytes: number;
}

interface CacheEntry<T> {
  signature: string;
  value: T;
  bytes: number;
}

/**
 * Bounded reuse for parsed and restored inactive transcripts. Keys are
 * session ids; a `versionOf` supplier reports the row's current revision
 * (null = the session is gone), so an in-memory copy dies with its row.
 */
export class SessionStoreTranscriptCache {
  private readonly parsed = new Map<string, CacheEntry<SessionData>>();
  private readonly restored = new Map<string, CacheEntry<StoreMessage[]>>();
  private parsedBytes = 0;
  private restoredBytes = 0;

  readParsed(
    sessionId: string,
    versionOf: () => SessionVersion | null,
    read: () => SessionData | null
  ): SessionData | null {
    const version = versionOf();
    if (!version) {
      this.invalidate(sessionId);
      return null;
    }
    const cached = this.parsed.get(sessionId);
    if (cached?.signature === version.signature) {
      this.touch(this.parsed, sessionId, cached);
      return cached.value;
    }
    this.remove(this.parsed, sessionId, "parsed");
    this.invalidateRestored(sessionId);
    const value = read();
    if (!value) return null;
    // Re-check after the read: a save during it must not admit stale content.
    const finalVersion = versionOf();
    if (finalVersion?.signature === version.signature) {
      this.insert(this.parsed, sessionId, version.signature, value, version.bytes, "parsed");
    }
    return value;
  }

  loadRestored(
    sessionId: string,
    versionOf: () => SessionVersion | null,
    idPrefix: string,
    load: (sessionId: string) => SessionData | null
  ): StoreMessage[] | null {
    const version = versionOf();
    const key = `${sessionId}\0${idPrefix}`;
    if (!version) {
      this.invalidateRestored(sessionId);
      const session = load(sessionId);
      return session
        ? migrateTurnPresentations(restoreSessionMessages(session.messages, idPrefix)).messages
        : null;
    }
    const cached = this.restored.get(key);
    if (cached?.signature === version.signature) {
      this.touch(this.restored, key, cached);
      return cached.value;
    }
    this.remove(this.restored, key, "restored");

    const session = load(sessionId);
    if (!session) return null;
    const messages = migrateTurnPresentations(
      restoreSessionMessages(session.messages, idPrefix)
    ).messages;
    const finalVersion = versionOf();
    if (finalVersion?.signature === version.signature) {
      this.insert(
        this.restored,
        key,
        finalVersion.signature,
        messages,
        version.bytes * 3,
        "restored"
      );
    }
    return messages;
  }

  invalidate(sessionId: string): void {
    this.remove(this.parsed, sessionId, "parsed");
    this.invalidateRestored(sessionId);
  }

  private invalidateRestored(sessionId: string): void {
    for (const key of this.restored.keys()) {
      if (key.startsWith(`${sessionId}\0`)) this.remove(this.restored, key, "restored");
    }
  }

  private touch<T>(cache: Map<string, CacheEntry<T>>, key: string, entry: CacheEntry<T>): void {
    cache.delete(key);
    cache.set(key, entry);
  }

  private insert<T>(
    cache: Map<string, CacheEntry<T>>,
    key: string,
    signature: string,
    value: T,
    bytes: number,
    kind: "parsed" | "restored"
  ): void {
    const entryLimit = kind === "parsed" ? PARSED_CACHE_ENTRY_BYTES : RESTORED_CACHE_ENTRY_BYTES;
    const totalLimit = kind === "parsed" ? PARSED_CACHE_TOTAL_BYTES : RESTORED_CACHE_TOTAL_BYTES;
    if (bytes > entryLimit) return;
    cache.set(key, { signature, value, bytes });
    if (kind === "parsed") this.parsedBytes += bytes;
    else this.restoredBytes += bytes;
    while (cache.size > CACHE_ENTRY_LIMIT || this.byteCount(kind) > totalLimit) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      this.remove(cache, oldest, kind);
    }
  }

  private remove<T>(
    cache: Map<string, CacheEntry<T>>,
    key: string,
    kind: "parsed" | "restored"
  ): void {
    const entry = cache.get(key);
    if (entry) {
      if (kind === "parsed") this.parsedBytes -= entry.bytes;
      else this.restoredBytes -= entry.bytes;
    }
    cache.delete(key);
  }

  private byteCount(kind: "parsed" | "restored"): number {
    return kind === "parsed" ? this.parsedBytes : this.restoredBytes;
  }
}
