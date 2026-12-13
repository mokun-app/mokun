/**
 * Online place lookup for clients without a platform geocoder (the Mac asks
 * MapKit itself). The IPC `resolvePlaces` turns a place card's places into
 * coordinates through the public OpenStreetMap Nominatim search.
 *
 * Usage policy (operations.osmfoundation.org/policies/nominatim): at most one
 * request per second for the whole app, a User-Agent that identifies the app,
 * results cached, no bulk or periodic use, no autocomplete. Here that is one
 * process-wide serial queue ({@link NominatimQueue}), `Mokun/<version>`, the
 * answer cache (`place-geocode-cache.ts`), lookups only when the user's card
 * asks (never a background sweep), and a cool-down after a 403 / 429 / 503.
 * The `mapLookupOnline` setting switches the lookup off; nothing is sent then.
 *
 * Models never supply coordinates (they invent them); the query strings come
 * from `places.ts` (`buildGeocodeQueries`). Failures end as `unavailable`,
 * never as a thrown error.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  opClass,
  recordDuration,
  resolveDeadline,
  type DurationOutcome
} from "../../utils/learned-deadline.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asRecordOrEmpty } from "../../utils/unknown-record.js";
import {
  geocodeCacheKey,
  memoryOnlyPlaceCache,
  persistentPlaceCache,
  type CachedGeocode,
  type GeocodePoint,
  type PlaceGeocodeCache
} from "./place-geocode-cache.js";
import { buildGeocodeQueries, type PlacesPresentation } from "./places.js";

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";

/**
 * Gap between two request starts. The policy's ceiling is one per second; the
 * margin keeps network jitter from compressing two requests below it.
 * @provenance contract
 */
const MIN_SPACING_MS = 1_100;
/**
 * Pause after the server refuses us (403 / 429 / 503): no retry, no queueing
 * behind it — the card shows its list until the cool-down ends.
 * @provenance design
 */
const REFUSED_COOLDOWN_MS = 10 * 60 * 1_000;
const REFUSAL_STATUSES: ReadonlySet<number> = new Set([403, 429, 503]);
const DEADLINE_CLASS = opClass("nominatim", "search");
/**
 * Deadline before a latency sample exists; a search answers in well under a second normally.
 * @provenance prior
 */
const DEADLINE_PRIOR_MS = 8_000;
/**
 * Lower clamp of the learned deadline (event-loop jitter, one slow DNS lookup).
 * @provenance cap
 */
const DEADLINE_FLOOR_MS = 3_000;
/**
 * What a hung server may cost one query, however often it timed out.
 * @provenance cap
 */
const DEADLINE_CEILING_MS = 20_000;

export type GeocodeOutcome =
  | ({ status: "found" } & GeocodePoint)
  | { status: "not_found" }
  | { status: "unavailable" };

export type PlaceFetch = (url: string, init: RequestInit) => Promise<Response>;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

/** Serial queue with the policy's spacing; one instance serves the whole process. */
export class NominatimQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private lastStart = Number.NEGATIVE_INFINITY;
  private refusedUntil = 0;

  /** True while the server's refusal cool-down runs. */
  get coolingDown(): boolean {
    return Date.now() < this.refusedUntil;
  }

  refused(): void {
    this.refusedUntil = Date.now() + REFUSED_COOLDOWN_MS;
  }

  /** Run `task` after every earlier task and at least {@link MIN_SPACING_MS} after the last start. */
  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T | undefined> {
    const next = this.tail.then(async () => {
      const wait = this.lastStart + MIN_SPACING_MS - Date.now();
      if (wait > 0) await sleep(wait, signal);
      if (signal?.aborted || this.coolingDown) return undefined;
      this.lastStart = Date.now();
      return task();
    });
    this.tail = next.catch((error) => noteSuppressedError("place-geocoder.queue", error));
    return next;
  }
}

const sharedQueue = new NominatimQueue();

/** Inflight queries by cache key: the same query asked twice at once costs one request. */
const inflight = new Map<string, Promise<GeocodeOutcome>>();

let versionMemo: string | undefined;

/** `Mokun/<version>`; the version comes from the nearest package.json above this module. */
export function placeGeocoderUserAgent(): string {
  if (versionMemo === undefined) {
    versionMemo = "0";
    try {
      let dir = path.dirname(fileURLToPath(import.meta.url));
      for (let depth = 0; depth < 6; depth += 1, dir = path.dirname(dir)) {
        const file = path.join(dir, "package.json");
        if (!existsSync(file)) continue;
        const version = asRecordOrEmpty(JSON.parse(readFileSync(file, "utf8"))).version;
        if (typeof version === "string" && version.trim()) {
          versionMemo = version.trim();
          break;
        }
      }
    } catch (error) {
      noteSuppressedError("place-geocoder.version", error, "probe");
    }
  }
  return `Mokun/${versionMemo}`;
}

function parsePoint(body: unknown): GeocodePoint | undefined {
  const first = Array.isArray(body) ? asRecordOrEmpty(body[0]) : {};
  const lat = Number(first.lat);
  const lng = Number(first.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return undefined;
  return { lat, lng };
}

async function requestNominatim(
  query: string,
  fetchImpl: PlaceFetch,
  queue: NominatimQueue,
  signal?: AbortSignal
): Promise<GeocodeOutcome> {
  const deadline = resolveDeadline(DEADLINE_CLASS, {
    floorMs: DEADLINE_FLOOR_MS,
    ceilingMs: DEADLINE_CEILING_MS,
    priorMs: DEADLINE_PRIOR_MS
  });
  const controller = new AbortController();
  const onAbort = (): void => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, deadline.ms);
  const started = performance.now();
  let outcome: DurationOutcome = "error";
  try {
    const url = `${NOMINATIM_SEARCH_URL}?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`;
    const response = await fetchImpl(url, {
      headers: { "User-Agent": placeGeocoderUserAgent(), Accept: "application/json" },
      signal: controller.signal
    });
    if (REFUSAL_STATUSES.has(response.status)) {
      queue.refused();
      return { status: "unavailable" };
    }
    if (!response.ok) return { status: "unavailable" };
    const point = parsePoint(await response.json());
    outcome = "ok";
    return point ? { status: "found", ...point } : { status: "not_found" };
  } catch (error) {
    if (timedOut) outcome = "timeout";
    else if (!signal?.aborted) noteSuppressedError("place-geocoder.request", error, "best-effort");
    return { status: "unavailable" };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    recordDuration(
      DEADLINE_CLASS,
      outcome === "timeout" ? deadline.ms : performance.now() - started,
      outcome
    );
  }
}

export interface PlaceLookupOptions {
  /** Where answers are remembered; incognito chats pass the memory-only cache. */
  cache: PlaceGeocodeCache;
  fetch?: PlaceFetch;
  queue?: NominatimQueue;
  signal?: AbortSignal;
}

/** One query: cache, then the queue. A `not_found` answer is cached too; `unavailable` never is. */
export async function geocodeQuery(
  query: string,
  options: PlaceLookupOptions
): Promise<GeocodeOutcome> {
  const key = geocodeCacheKey(query);
  if (key === "") return { status: "not_found" };
  const cached = options.cache.get(key);
  if (cached !== undefined) {
    return cached ? { status: "found", ...cached } : { status: "not_found" };
  }
  const queue = options.queue ?? sharedQueue;
  if (queue.coolingDown) return { status: "unavailable" };
  const flightKey = `${options.cache.persistent ? "disk" : "memory"}\n${key}`;
  const pending = inflight.get(flightKey);
  if (pending) return pending;
  const fetchImpl: PlaceFetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const flight = (async (): Promise<GeocodeOutcome> => {
    const answered = await queue.run(
      () => requestNominatim(query, fetchImpl, queue, options.signal),
      options.signal
    );
    const outcome = answered ?? { status: "unavailable" as const };
    if (outcome.status !== "unavailable") {
      const value: CachedGeocode =
        outcome.status === "found" ? { lat: outcome.lat, lng: outcome.lng } : null;
      options.cache.set(key, value);
    }
    return outcome;
  })().finally(() => inflight.delete(flightKey));
  inflight.set(flightKey, flight);
  return flight;
}

export interface ResolvePlacesRequest {
  /** The `mapLookupOnline` setting (absent counts as on). */
  enabled: boolean;
  /** Incognito chat: look-ups are remembered in memory only. */
  incognito: boolean;
  configDir: string;
  places: PlacesPresentation;
  signal?: AbortSignal;
  fetch?: PlaceFetch;
  queue?: NominatimQueue;
}

export interface ResolvePlacesResult {
  success: boolean;
  coordinates?: Array<GeocodePoint | null>;
  reason?: "disabled" | "not_found" | "unavailable";
}

/**
 * Coordinates for every place of a card, in the card's order. A place that
 * cannot be located is `null`; with no point at all the reason says why:
 * `unavailable` when the service could not answer, else `not_found`.
 */
export async function resolvePlaceCoordinates(
  request: ResolvePlacesRequest
): Promise<ResolvePlacesResult> {
  if (!request.enabled) return { success: false, reason: "disabled" };
  const cache = request.incognito
    ? memoryOnlyPlaceCache()
    : persistentPlaceCache(request.configDir);
  const options: PlaceLookupOptions = {
    cache,
    ...(request.fetch ? { fetch: request.fetch } : {}),
    ...(request.queue ? { queue: request.queue } : {}),
    ...(request.signal ? { signal: request.signal } : {})
  };
  const coordinates: Array<GeocodePoint | null> = [];
  let unavailable = false;
  for (const place of request.places.places) {
    let point: GeocodePoint | null = null;
    for (const query of buildGeocodeQueries(place, request.places.region)) {
      const outcome = await geocodeQuery(query, options).catch((error): GeocodeOutcome => {
        noteSuppressedError("place-geocoder.resolve", error, "best-effort");
        return { status: "unavailable" };
      });
      if (outcome.status === "found") {
        point = { lat: outcome.lat, lng: outcome.lng };
        break;
      }
      if (outcome.status === "unavailable") {
        unavailable = true;
        break;
      }
    }
    coordinates.push(point);
  }
  if (coordinates.some((point) => point !== null)) return { success: true, coordinates };
  return { success: false, reason: unavailable ? "unavailable" : "not_found" };
}
