import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import {
  PLACE_GEOCODE_CACHE_FILE,
  PlaceGeocodeCache,
  geocodeCacheKey,
  memoryOnlyPlaceCache,
  persistentPlaceCache
} from "./place-geocode-cache.js";

const DAY = 24 * 60 * 60 * 1_000;

describe("PlaceGeocodeCache", () => {
  it("normalizes case, accents and spacing into one key", () => {
    expect(geocodeCacheKey("  Café   Beispiel,\nBerlin ")).toBe("cafe beispiel, berlin");
  });

  it("expires a found place after weeks and a miss after days", () => {
    let now = 1_000;
    const cache = new PlaceGeocodeCache({ now: () => now });
    cache.set("found", { lat: 52.5, lng: 13.4 });
    cache.set("missing", null);
    now += 2 * DAY;
    expect(cache.get("missing")).toBeNull();
    expect(cache.get("found")).toEqual({ lat: 52.5, lng: 13.4 });
    now += 2 * DAY;
    expect(cache.get("missing")).toBeUndefined();
    expect(cache.get("found")).toEqual({ lat: 52.5, lng: 13.4 });
    now += 40 * DAY;
    expect(cache.get("found")).toBeUndefined();
  });

  it("evicts the least recently used entry past the cap", () => {
    const cache = new PlaceGeocodeCache();
    for (let index = 0; index < 2_000; index += 1) cache.set(`q${index}`, { lat: 1, lng: 2 });
    expect(cache.get("q0")).not.toBeUndefined();
    cache.set("newest", null);
    expect(cache.size).toBe(2_000);
    expect(cache.get("q1")).toBeUndefined();
    expect(cache.get("q0")).not.toBeUndefined();
  });

  it("persists to disk and reloads", async () => {
    const dir = await makeTempDir("place-cache-");
    const file = path.join(dir, PLACE_GEOCODE_CACHE_FILE);
    const first = persistentPlaceCache(dir);
    first.set("alpha", { lat: 48.1, lng: 11.6 });
    first.set("beta", null);
    first.flush();
    const doc = JSON.parse(readFileSync(file, "utf8"));
    expect(doc.schemaVersion).toBe(1);
    expect(doc.entries.map((row: { key: string }) => row.key)).toEqual(["alpha", "beta"]);

    const reloaded = new PlaceGeocodeCache({ filePath: file });
    expect(reloaded.get("alpha")).toEqual({ lat: 48.1, lng: 11.6 });
    expect(reloaded.get("beta")).toBeNull();
  });

  it("never writes a memory-only cache", async () => {
    const dir = await makeTempDir("place-cache-mem-");
    const cache = memoryOnlyPlaceCache();
    cache.set("secret", { lat: 1, lng: 1 });
    cache.flush();
    expect(cache.persistent).toBe(false);
    expect(existsSync(path.join(dir, PLACE_GEOCODE_CACHE_FILE))).toBe(false);
  });
});
