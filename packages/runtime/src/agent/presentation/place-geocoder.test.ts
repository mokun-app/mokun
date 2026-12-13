import { existsSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLACE_GEOCODE_CACHE_FILE, PlaceGeocodeCache } from "./place-geocode-cache.js";
import {
  NominatimQueue,
  geocodeQuery,
  placeGeocoderUserAgent,
  resolvePlaceCoordinates,
  type PlaceFetch
} from "./place-geocoder.js";
import { buildPlacesPresentation } from "./places.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function hit(lat: string, lon: string): Response {
  return jsonResponse([{ lat, lon }]);
}

const card = buildPlacesPresentation({
  region: "Berlin, Germany",
  places: [{ name: "Café Beispiel", address: "Musterstraße 1" }, { name: "Bar Muster" }]
});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("geocodeQuery", () => {
  it("sends an identifying User-Agent and caches the answer", async () => {
    const fetchImpl = vi.fn<PlaceFetch>(async () => hit("52.5", "13.4"));
    const cache = new PlaceGeocodeCache();
    const options = { cache, fetch: fetchImpl, queue: new NominatimQueue() };
    const first = await geocodeQuery("Café Beispiel, Berlin", options);
    expect(first).toEqual({ status: "found", lat: 52.5, lng: 13.4 });
    const url = String(fetchImpl.mock.calls[0]?.[0]);
    expect(url.startsWith("https://nominatim.openstreetmap.org/search?")).toBe(true);
    expect(url).toContain("format=jsonv2");
    expect(url).toContain("limit=1");
    expect(url).toContain(encodeURIComponent("Café Beispiel, Berlin"));
    const headers = fetchImpl.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toBe(placeGeocoderUserAgent());
    expect(headers["User-Agent"]).toMatch(/^Mokun\/\S+$/);

    const again = await geocodeQuery("  café beispiel,  BERLIN", options);
    expect(again).toEqual(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("spaces requests at least one second apart, one at a time", async () => {
    const starts: number[] = [];
    let running = 0;
    let overlap = false;
    const fetchImpl: PlaceFetch = async () => {
      starts.push(Date.now());
      running += 1;
      overlap ||= running > 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      running -= 1;
      return hit("1", "2");
    };
    const options = {
      cache: new PlaceGeocodeCache(),
      fetch: fetchImpl,
      queue: new NominatimQueue()
    };
    const all = Promise.all(["a", "b", "c"].map((q) => geocodeQuery(q, options)));
    await vi.advanceTimersByTimeAsync(10_000);
    await all;
    expect(starts).toHaveLength(3);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(1_000);
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(1_000);
    expect(overlap).toBe(false);
  });

  it("asks the same query once while it is in flight", async () => {
    const fetchImpl = vi.fn<PlaceFetch>(async () => hit("1", "2"));
    const options = {
      cache: new PlaceGeocodeCache(),
      fetch: fetchImpl,
      queue: new NominatimQueue()
    };
    const both = Promise.all([geocodeQuery("same", options), geocodeQuery("Same", options)]);
    await vi.advanceTimersByTimeAsync(5_000);
    await both;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("caches not_found but not a failure", async () => {
    const fetchImpl = vi
      .fn<PlaceFetch>()
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({}, 500))
      .mockResolvedValue(hit("3", "4"));
    const cache = new PlaceGeocodeCache();
    const queue = new NominatimQueue();
    const options = { cache, fetch: fetchImpl, queue };
    const run = async (query: string) => {
      const pending = geocodeQuery(query, options);
      await vi.advanceTimersByTimeAsync(2_000);
      return pending;
    };
    expect(await run("nothing")).toEqual({ status: "not_found" });
    expect(await run("nothing")).toEqual({ status: "not_found" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await run("flaky")).toEqual({ status: "unavailable" });
    expect(await run("flaky")).toEqual({ status: "found", lat: 3, lng: 4 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("stops asking for ten minutes after the server refuses", async () => {
    const fetchImpl = vi.fn<PlaceFetch>(async () => jsonResponse({}, 429));
    const options = {
      cache: new PlaceGeocodeCache(),
      fetch: fetchImpl,
      queue: new NominatimQueue()
    };
    const first = geocodeQuery("one", options);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await first).toEqual({ status: "unavailable" });
    expect(await geocodeQuery("two", options)).toEqual({ status: "unavailable" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(11 * 60 * 1_000);
    fetchImpl.mockResolvedValue(hit("5", "6"));
    const later = geocodeQuery("two", options);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await later).toEqual({ status: "found", lat: 5, lng: 6 });
  });

  it("gives up on a hung request at the deadline", async () => {
    const fetchImpl: PlaceFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const options = {
      cache: new PlaceGeocodeCache(),
      fetch: fetchImpl,
      queue: new NominatimQueue()
    };
    const pending = geocodeQuery("hung", options);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await pending).toEqual({ status: "unavailable" });
  });

  it("rejects out-of-range coordinates", async () => {
    const fetchImpl = vi.fn<PlaceFetch>(async () => hit("91", "10"));
    const options = {
      cache: new PlaceGeocodeCache(),
      fetch: fetchImpl,
      queue: new NominatimQueue()
    };
    const pending = geocodeQuery("pole", options);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await pending).toEqual({ status: "not_found" });
  });
});

describe("resolvePlaceCoordinates", () => {
  it("makes no request when the setting is off", async () => {
    const fetchImpl = vi.fn<PlaceFetch>();
    const result = await resolvePlaceCoordinates({
      enabled: false,
      incognito: false,
      configDir: await makeTempDir("place-off-"),
      places: card,
      fetch: fetchImpl
    });
    expect(result).toEqual({ success: false, reason: "disabled" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("keeps the card's order, tries the name when the address finds nothing", async () => {
    const queries: string[] = [];
    const fetchImpl: PlaceFetch = async (url) => {
      const q = decodeURIComponent(new URL(url).searchParams.get("q") ?? "");
      queries.push(q);
      if (q === "Musterstraße 1") return jsonResponse([]);
      if (q === "Café Beispiel, Berlin, Germany") return hit("52.5", "13.4");
      return jsonResponse([]);
    };
    const pending = resolvePlaceCoordinates({
      enabled: true,
      incognito: true,
      configDir: await makeTempDir("place-order-"),
      places: card,
      fetch: fetchImpl,
      queue: new NominatimQueue()
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await pending).toEqual({
      success: true,
      coordinates: [{ lat: 52.5, lng: 13.4 }, null]
    });
    expect(queries).toEqual([
      "Musterstraße 1, Berlin, Germany",
      "Café Beispiel, Berlin, Germany",
      "Bar Muster, Berlin, Germany"
    ]);
  });

  it("reports unavailable when the service cannot answer", async () => {
    const pending = resolvePlaceCoordinates({
      enabled: true,
      incognito: true,
      configDir: await makeTempDir("place-down-"),
      places: buildPlacesPresentation({ places: [{ name: "Offline Probe Eleven" }] }),
      fetch: async () => {
        throw new Error("offline");
      },
      queue: new NominatimQueue()
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await pending).toEqual({ success: false, reason: "unavailable" });
  });

  it("writes nothing to disk for an incognito chat, and persists otherwise", async () => {
    const configDir = await makeTempDir("place-incognito-");
    const single = buildPlacesPresentation({ places: [{ name: "Gallery Test Nine" }] });
    const run = async (incognito: boolean) => {
      const pending = resolvePlaceCoordinates({
        enabled: true,
        incognito,
        configDir,
        places: single,
        fetch: async () => hit("10", "20"),
        queue: new NominatimQueue()
      });
      await vi.advanceTimersByTimeAsync(2_000);
      return pending;
    };
    expect(await run(true)).toEqual({ success: true, coordinates: [{ lat: 10, lng: 20 }] });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(existsSync(path.join(configDir, PLACE_GEOCODE_CACHE_FILE))).toBe(false);

    const other = buildPlacesPresentation({ places: [{ name: "Gallery Test Ten" }] });
    const persisted = resolvePlaceCoordinates({
      enabled: true,
      incognito: false,
      configDir,
      places: other,
      fetch: async () => hit("11", "21"),
      queue: new NominatimQueue()
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await persisted;
    expect(existsSync(path.join(configDir, PLACE_GEOCODE_CACHE_FILE))).toBe(true);
  });
});
