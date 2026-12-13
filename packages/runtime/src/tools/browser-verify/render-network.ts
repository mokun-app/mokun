/**
 * Network policy of every headless render of a model-written page: the one the
 * live viewer enforces (`agent/provenance/artifact-network-policy.ts`). Library
 * CDN and font hosts serve scripts, styles and fonts; everything else —
 * remote images, fetch/XHR, other hosts, any non-GET — is blocked and reported,
 * so a page renders and fails here exactly as it does when the user opens it.
 *
 * Admitted requests are fetched by the host, outside any page context (no
 * cookies or credentials, no followed redirects: a redirect is a new request
 * through this policy), under a bounded timeout and size. A host that could not
 * be reached is skipped for a while, so an offline machine costs one timeout,
 * not one per request; concurrent requests for one address share a download.
 * Successful library bodies are cached in memory for a while, which also keeps
 * repeated renders of the same page identical. A render that must see the live
 * site (a capture) uses a private store instead of the shared one.
 */

import type { Route } from "playwright";

import { isArtifactLibraryHost } from "../../agent/provenance/artifact-network-policy.js";
import {
  opClass,
  startLearnedDeadline,
  type LearnedDeadlineSpec
} from "../../utils/learned-deadline.js";
import { isTimeoutError } from "../../utils/deadline.js";
import { readCapped } from "../../utils/guarded-fetch.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Resource types the viewer CSP admits from a library host (`script-src`, `style-src`, `font-src`). */
const VIEWER_RESOURCE_TYPES: ReadonlySet<string> = new Set(["script", "stylesheet", "font"]);

/** One host-side library fetch (request and body); a miss skips the host for HOST_DOWN_MS, so the cap is a patient one. */
const FETCH_DEADLINE: LearnedDeadlineSpec = {
  key: opClass("fetch", "render-library"),
  priorMs: 8_000,
  ceilingMs: 30_000
};
const HOST_DOWN_MS = 60_000; // @provenance design a host that missed is skipped for a minute so renders do not each wait on it
const CACHE_TTL_MS = 10 * 60_000;
const MAX_BODY_BYTES = 24_000_000; // @provenance cap
const MAX_CACHED_BODY_BYTES = 8_000_000; // @provenance cap
const MAX_CACHE_BYTES = 32_000_000; // @provenance cap
const MAX_LISTED = 12; // @provenance cap

/** Whether a request may leave the render page for the network (async: a host may need a DNS verdict). */
export type ViewerRequestPolicy = (url: URL, resourceType: string) => boolean | Promise<boolean>;

/** The viewer CSP names library hosts without a port, so only the default port (`url.port === ""`) and no credentials match. */
export const viewerRequestPolicy = (url: URL, resourceType: string): boolean =>
  url.protocol === "https:" &&
  url.port === "" &&
  !url.username &&
  !url.password &&
  isArtifactLibraryHost(url.hostname) &&
  VIEWER_RESOURCE_TYPES.has(resourceType);

/** Resource types a captured live page loads from its own origin. */
const CAPTURE_ORIGIN_TYPES: ReadonlySet<string> = new Set([
  "document",
  "stylesheet",
  "script",
  "font",
  "image",
  "fetch",
  "xhr"
]);
/** What a captured page may take from other hosts: styles and fonts, never scripts or data. */
const CAPTURE_SHARED_TYPES: ReadonlySet<string> = new Set(["stylesheet", "font"]);

/**
 * The per-capture allow-list for loading a live site once (design-system
 * capture): its own origin (page, scripts, data, images), plus stylesheets and
 * fonts from hosts `sharedHost` admits (asked once per `host:port`, so the guard
 * sees a non-default port and judges it), plus the
 * viewer's library hosts. Everything else is blocked and reported like any
 * other render.
 */
export function captureRequestPolicy(allow: {
  pageOrigin: string;
  /** Receives `url.host` (with the port unless it is the scheme's default). */
  sharedHost: (host: string) => boolean | Promise<boolean>;
}): ViewerRequestPolicy {
  const verdicts = new Map<string, Promise<boolean>>();
  return async (url, resourceType) => {
    if (url.origin === allow.pageOrigin) return CAPTURE_ORIGIN_TYPES.has(resourceType);
    if (viewerRequestPolicy(url, resourceType)) return true;
    if (url.protocol !== "https:" || !CAPTURE_SHARED_TYPES.has(resourceType)) return false;
    let verdict = verdicts.get(url.host);
    if (!verdict) {
      verdict = Promise.resolve(allow.sharedHost(url.host));
      verdicts.set(url.host, verdict);
    }
    return verdict;
  };
}

export interface RenderNetworkReport {
  /** `host (resource type)` of requests the viewer policy blocked. */
  blocked: string[];
  /** Admitted requests that did not load: `url` or `url (HTTP 404)`; a page file of a type the render does not serve: `path (file type not served)`. */
  failed: string[];
  /** `path (resource type)` of files the page asked for from its own folder that are not there. */
  missing: string[];
}

/**
 * A request for the page's own folder that no file answers. It is a fact about
 * the page's files, never a network policy verdict, so it never reaches `policy`.
 */
export interface UnavailableAsset {
  /** Path relative to the page. */
  unavailable: string;
  why: "missing" | "type";
}

export interface RenderNetwork {
  handle(route: Route): Promise<void>;
  /**
   * The body of a GET the policy admits for `resourceType`, read through the
   * same host fetch and store as the page's own requests (a page script's
   * `fetch` is a different resource type and stays blocked). Null when the
   * policy refuses it, the host cannot be reached or the answer is an error.
   * `headers` are what the page would have sent (a host may answer by browser).
   */
  fetchAdmitted(
    url: string,
    resourceType: string,
    headers?: Record<string, string>
  ): Promise<Buffer | null>;
  /** Record a request an asset server answered with `UnavailableAsset`. */
  noteUnavailable(asset: UnavailableAsset, resourceType: string): void;
  report(): RenderNetworkReport;
}

interface CachedResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/** `unreachable`: the connection failed or timed out (the host is skipped for a while); `oversize`: the body passed the cap. */
type Download = { entry: CachedResponse } | { failure: "unreachable" | "oversize" };

interface FetchStore {
  cache: Map<string, { entry: CachedResponse; expiresAt: number }>;
  cachedBytes: number;
  inFlight: Map<string, Promise<Download>>;
  hostDownUntil: Map<string, number>;
}

const createFetchStore = (): FetchStore => ({
  cache: new Map(),
  cachedBytes: 0,
  inFlight: new Map(),
  hostDownUntil: new Map()
});

const sharedStore = createFetchStore();

function evict(store: FetchStore, key: string): void {
  const old = store.cache.get(key);
  if (!old) return;
  store.cache.delete(key);
  store.cachedBytes -= old.entry.body.length;
}

function remember(store: FetchStore, key: string, entry: CachedResponse): void {
  if (entry.body.length > MAX_CACHED_BODY_BYTES) return;
  evict(store, key);
  store.cache.set(key, { entry, expiresAt: Date.now() + CACHE_TTL_MS });
  store.cachedBytes += entry.body.length;
  for (const oldest of store.cache.keys()) {
    if (store.cachedBytes <= MAX_CACHE_BYTES) break;
    evict(store, oldest);
  }
}

/** Forget cached library bodies and unreachable hosts (tests, offline-to-online transitions). */
export function resetRenderNetworkState(): void {
  sharedStore.cache.clear();
  sharedStore.cachedBytes = 0;
  sharedStore.hostDownUntil.clear();
}

/** What the shared store holds, for tests. */
export const renderNetworkCacheSize = (): { entries: number; bytes: number } => ({
  entries: sharedStore.cache.size,
  bytes: sharedStore.cachedBytes
});

const HOP_HEADERS = new Set(["content-encoding", "content-length", "transfer-encoding"]);
/** Never forwarded to the host, and never handed to the page from a response. */
const CREDENTIAL_HEADERS = new Set([
  "cookie",
  "authorization",
  "proxy-authorization",
  "set-cookie",
  "set-cookie2"
]);
const CONNECTION_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "upgrade",
  "te",
  "accept-encoding",
  "content-length",
  "transfer-encoding"
]);

function pick(headers: Record<string, string>, drop: ReadonlySet<string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !drop.has(name.toLowerCase()))
  );
}

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch (error) {
    noteSuppressedError("render-network.parse-url", error, "probe");
    return null;
  }
}

async function settle(work: Promise<unknown>, site: string): Promise<void> {
  await work.catch((error: unknown) => noteSuppressedError(site, error, "best-effort"));
}

async function download(url: URL, headers: Record<string, string>): Promise<Download> {
  const run = startLearnedDeadline(FETCH_DEADLINE);
  try {
    const response = await fetch(url, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(run.deadline.ms)
    });
    const body = await readCapped(response, MAX_BODY_BYTES);
    if (!body) return { failure: "oversize" };
    run.settle("ok");
    return {
      entry: {
        status: response.status,
        headers: pick(
          Object.fromEntries(response.headers),
          new Set([...HOP_HEADERS, ...CREDENTIAL_HEADERS])
        ),
        body
      }
    };
  } catch (error) {
    run.settle(isTimeoutError(error) ? "timeout" : "error");
    noteSuppressedError("render-network.fetch", error, "best-effort");
    return { failure: "unreachable" };
  }
}

/** One download per address at a time; the host is skipped for a while after a failed connection. */
async function load(
  store: FetchStore,
  url: URL,
  headers: Record<string, string>
): Promise<Download> {
  const key = url.href;
  const hit = store.cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return { entry: hit.entry };
  evict(store, key);
  if ((store.hostDownUntil.get(url.host) ?? 0) > Date.now()) return { failure: "unreachable" };
  const running = store.inFlight.get(key);
  if (running) return running;
  const pending = download(url, headers)
    .then((result) => {
      if ("failure" in result) {
        if (result.failure === "unreachable")
          store.hostDownUntil.set(url.host, Date.now() + HOST_DOWN_MS);
      } else if (result.entry.status === 200) {
        remember(store, key, result.entry);
      }
      return result;
    })
    .finally(() => store.inFlight.delete(key));
  store.inFlight.set(key, pending);
  return pending;
}

export interface RenderNetworkOptions {
  /** `false`: a private store, so a live capture never reads or feeds the bodies and host verdicts other renders share. */
  shared?: boolean;
}

export function createRenderNetwork(
  policy: ViewerRequestPolicy = viewerRequestPolicy,
  options: RenderNetworkOptions = {}
): RenderNetwork {
  const store = options.shared === false ? createFetchStore() : sharedStore;
  const blocked = new Set<string>();
  const failed = new Set<string>();
  const missing = new Set<string>();

  const fetchAdmitted = async (route: Route, url: URL): Promise<void> => {
    const result = await load(
      store,
      url,
      pick(route.request().headers(), new Set([...CREDENTIAL_HEADERS, ...CONNECTION_HEADERS]))
    );
    if ("failure" in result) {
      failed.add(url.href);
      return settle(route.abort("failed"), "render-network.abort-failed");
    }
    if (result.entry.status >= 400) failed.add(`${url.href} (HTTP ${result.entry.status})`);
    return settle(route.fulfill(result.entry), "render-network.fulfill");
  };

  return {
    async handle(route) {
      const request = route.request();
      const url = parseUrl(request.url());
      if (!url) return settle(route.abort(), "render-network.abort-invalid");
      const type = request.resourceType();
      if (request.method() === "GET" && (await policy(url, type))) return fetchAdmitted(route, url);
      if (url.protocol === "https:" || url.protocol === "http:")
        blocked.add(`${url.host} (${type})`);
      return settle(route.abort("blockedbyclient"), "render-network.abort-blocked");
    },
    async fetchAdmitted(raw, resourceType, headers = {}) {
      const url = parseUrl(raw);
      if (!url || !(await policy(url, resourceType))) return null;
      const result = await load(
        store,
        url,
        pick(headers, new Set([...CREDENTIAL_HEADERS, ...CONNECTION_HEADERS]))
      );
      return "entry" in result && result.entry.status === 200 ? result.entry.body : null;
    },
    noteUnavailable(asset, resourceType) {
      if (asset.why === "missing") missing.add(`${asset.unavailable} (${resourceType})`);
      else failed.add(`${asset.unavailable} (file type not served)`);
    },
    report: () => ({
      blocked: [...blocked].slice(0, MAX_LISTED),
      failed: [...failed].slice(0, MAX_LISTED),
      missing: [...missing].slice(0, MAX_LISTED)
    })
  };
}
