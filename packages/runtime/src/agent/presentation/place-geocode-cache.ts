/**
 * The place geocoder's answer cache (`place-geocoder.ts`). The public
 * Nominatim server asks every client to cache results and never repeat a
 * query, so each answer — a point or "nothing found" — is kept, newest last.
 *
 * A persistent cache is `<configDir>/place-geocode-cache.json` (versioned
 * store, atomic write, debounced). The memory-only cache serves incognito
 * chats: nothing they look up reaches the disk.
 */

import path from "node:path";

import { readJsonStore, writeJsonStore, type VersionedDoc } from "../../utils/json-store.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { foldForMatch } from "../../utils/text-segmentation.js";

export interface GeocodePoint {
  lat: number;
  lng: number;
}

/** A point, or `null` for a query the geocoder answered with nothing. */
export type CachedGeocode = GeocodePoint | null;

/**
 * A found place keeps its position this long; streets and venues move rarely.
 * @provenance design
 */
const HIT_TTL_MS = 30 * 24 * 60 * 60 * 1_000;
/**
 * A "nothing found" answer is re-asked sooner: a misspelt or too vague query
 * may succeed with a better string, and OSM data gains places.
 * @provenance design
 */
const MISS_TTL_MS = 3 * 24 * 60 * 60 * 1_000;
/**
 * Entries kept, least recently used evicted first (about 150 kB on disk).
 * @provenance cap
 */
const MAX_ENTRIES = 2_000;
/**
 * Disk writes are coalesced; a crash loses at most this much lookup history.
 * @provenance design
 */
const PERSIST_DEBOUNCE_MS = 2_000;
const STORE_SCHEMA_VERSION = 1;
export const PLACE_GEOCODE_CACHE_FILE = "place-geocode-cache.json";

interface StoredEntry {
  key: string;
  lat: number | null;
  lng: number | null;
  at: number;
}

interface CacheDoc extends VersionedDoc {
  /** Least recently used first. */
  entries: StoredEntry[];
}

/** One normalized key per query: case, accents and spacing do not make a new request. */
export function geocodeCacheKey(query: string): string {
  return foldForMatch(query).replace(/\s+/gu, " ").trim();
}

function validCoordinate(value: unknown, limit: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;
}

export class PlaceGeocodeCache {
  private readonly entries = new Map<string, { value: CachedGeocode; at: number }>();
  private readonly filePath: string | undefined;
  private readonly now: () => number;
  private storeWritable = true;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Without `filePath` the cache lives in memory only. */
  constructor(options: { filePath?: string; now?: () => number } = {}) {
    this.filePath = options.filePath;
    this.now = options.now ?? Date.now;
    if (this.filePath) this.load(this.filePath);
  }

  get persistent(): boolean {
    return this.filePath !== undefined;
  }

  get size(): number {
    return this.entries.size;
  }

  /** `undefined`: never asked, or the answer expired. A hit counts as use. */
  get(key: string): CachedGeocode | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    const ttl = entry.value === null ? MISS_TTL_MS : HIT_TTL_MS;
    if (this.now() - entry.at >= ttl) {
      this.entries.delete(key);
      this.markDirty();
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: CachedGeocode): void {
    this.entries.delete(key);
    this.entries.set(key, { value, at: this.now() });
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    this.markDirty();
  }

  /** Write pending changes now (also what the debounce timer runs). */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.dirty || !this.filePath || !this.storeWritable) return;
    this.dirty = false;
    try {
      writeJsonStore<CacheDoc>(this.filePath, STORE_SCHEMA_VERSION, {
        schemaVersion: STORE_SCHEMA_VERSION,
        entries: [...this.entries].map(([key, { value, at }]) => ({
          key,
          lat: value?.lat ?? null,
          lng: value?.lng ?? null,
          at
        }))
      });
    } catch (error) {
      noteSuppressedError("place-geocode-cache.persist", error, "best-effort");
    }
  }

  private load(filePath: string): void {
    const { doc, source } = readJsonStore<CacheDoc>({
      path: filePath,
      schemaVersion: STORE_SCHEMA_VERSION,
      defaults: () => ({ schemaVersion: STORE_SCHEMA_VERSION, entries: [] }),
      onWarn: (message) => noteSuppressedError("place-geocode-cache.load", new Error(message))
    });
    this.storeWritable = source !== "downgraded";
    for (const row of Array.isArray(doc.entries) ? doc.entries : []) {
      if (!row || typeof row.key !== "string" || !Number.isFinite(row.at)) continue;
      if (row.lat === null && row.lng === null) {
        this.entries.set(row.key, { value: null, at: row.at });
      } else if (validCoordinate(row.lat, 90) && validCoordinate(row.lng, 180)) {
        this.entries.set(row.key, { value: { lat: row.lat, lng: row.lng }, at: row.at });
      }
    }
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  private markDirty(): void {
    this.dirty = true;
    if (!this.filePath || this.timer) return;
    this.timer = setTimeout(() => this.flush(), PERSIST_DEBOUNCE_MS);
    (this.timer as { unref?: () => void }).unref?.();
  }
}

const persistentCaches = new Map<string, PlaceGeocodeCache>();
let memoryOnlyCache: PlaceGeocodeCache | undefined;

/** The one persistent cache of a config dir, shared by every session of the process. */
export function persistentPlaceCache(configDir: string): PlaceGeocodeCache {
  const filePath = path.join(path.resolve(configDir), PLACE_GEOCODE_CACHE_FILE);
  let cache = persistentCaches.get(filePath);
  if (!cache) {
    cache = new PlaceGeocodeCache({ filePath });
    persistentCaches.set(filePath, cache);
  }
  return cache;
}

/** Incognito chats: answers live until the process ends and are never written. */
export function memoryOnlyPlaceCache(): PlaceGeocodeCache {
  memoryOnlyCache ??= new PlaceGeocodeCache();
  return memoryOnlyCache;
}
