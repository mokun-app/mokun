/**
 * The browser pane's filter lists come from uBlock Origin's own catalog
 * (`assets.json`): every list uBO enables by default (its filters, EasyList,
 * EasyPrivacy, malware and server lists) plus every regional list — all
 * languages, no choice by locale. Annoyance lists (cookie notices, social
 * widgets) stay off, as in uBO. Lists are fetched from their maintainers'
 * hosts and uBO's CDN mirrors, `!#include` parts inlined where they stand.
 */

import { createHash } from "node:crypto";

import { unknownErrorMessage } from "../../utils/unknown-error.js";

/** The catalog's own sources, as its `assets.json` entry lists them. */
export const UBO_CATALOG_URLS = [
  "https://raw.githubusercontent.com/gorhill/uBlock/master/assets/assets.json",
  "https://ublockorigin.github.io/uAssetsCDN/ublock/assets.json",
  "https://ublockorigin.pages.dev/ublock/assets.json",
  "https://cdn.jsdelivr.net/gh/gorhill/uBlock@master/assets/assets.json"
];

/**
 * The engine library's scriptlet and redirect bodies (JavaScript the page runs),
 * read from the commit of the installed @ghostery/adblocker release, never a branch.
 * @provenance external
 */
const RESOURCES_URL =
  "https://raw.githubusercontent.com/ghostery/adblocker/c4c20aa63e3a72113f66777cf35a3f58877a36ee/packages/adblocker/assets/ublock-origin/resources.json";
/**
 * SHA-256 of that file; a body that differs is not loaded.
 * @provenance external
 */
const RESOURCES_SHA256 = "e14b498f693c4166d27971f7fdfe49b167c139a8e659cc59bedc9ab29a2348f5";

export interface ResourcesPin {
  url: string;
  sha256: string;
}

export const PINNED_RESOURCES: ResourcesPin = { url: RESOURCES_URL, sha256: RESOURCES_SHA256 };

/**
 * Per request; the slowest list measured ~2 s (2026-10-07).
 * @provenance measured
 */
const LIST_FETCH_TIMEOUT_MS = 30_000;

export interface CatalogFilterList {
  key: string;
  /** CDN mirrors first (uBO spares the maintainers' hosts the same way), then the origin. */
  urls: string[];
}

interface CatalogEntry {
  content?: unknown;
  group?: unknown;
  off?: unknown;
  contentURL?: unknown;
  cdnURLs?: unknown;
}

function httpsUrls(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value];
  return list.filter((url): url is string => typeof url === "string" && url.startsWith("https://"));
}

/** uBO's default selection plus every regional list. */
export function selectCatalogLists(catalog: unknown): CatalogFilterList[] {
  if (!catalog || typeof catalog !== "object")
    throw new Error("The uBlock Origin list catalog is not an object.");
  const lists: CatalogFilterList[] = [];
  for (const [key, raw] of Object.entries(catalog as Record<string, CatalogEntry>)) {
    if (!raw || raw.content !== "filters") continue;
    if (raw.off === true && raw.group !== "regions") continue;
    const urls = [...new Set([...httpsUrls(raw.cdnURLs), ...httpsUrls(raw.contentURL)])];
    if (urls.length > 0) lists.push({ key, urls });
  }
  return lists;
}

export interface DownloadedFilterLists {
  text: string;
  /** Catalog keys of lists no mirror delivered. */
  missing: string[];
}

/** One list download: bounded in time, HTTP errors are failures. */
async function fetchFilterListResponse(fetchImpl: typeof fetch, url: string): Promise<Response> {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(LIST_FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response;
}

async function fetchText(fetchImpl: typeof fetch, url: string): Promise<string> {
  const text = await (await fetchFilterListResponse(fetchImpl, url)).text();
  // A captive portal or error page answers 200 with HTML — never parse that as filters.
  if (/^\s*</.test(text)) throw new Error(`${url} is not a filter list`);
  return text;
}

async function fetchFirst(
  fetchImpl: typeof fetch,
  urls: string[]
): Promise<{ url: string; text: string }> {
  let lastError: unknown = new Error("no mirror");
  for (const url of urls) {
    try {
      return { url, text: await fetchText(fetchImpl, url) };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** `!#include part.txt` → the part's lines in place, so an enclosing `!#if` still applies. Same origin only, like uBO. */
async function inlineIncludes(
  fetchImpl: typeof fetch,
  listUrl: string,
  text: string
): Promise<string> {
  const lines = text.split("\n");
  const origin = new URL(listUrl).origin;
  const parts = await Promise.all(
    lines.map(async (line) => {
      if (!line.startsWith("!#include ")) return line;
      const target = new URL(line.slice("!#include ".length).trim(), listUrl);
      if (target.origin !== origin) return `! skipped cross-origin include: ${target.href}`;
      return fetchText(fetchImpl, target.href);
    })
  );
  return parts.join("\n");
}

/** Every selected list that some mirror delivers; throws only when the catalog or every list is out of reach. */
export async function downloadFilterLists(fetchImpl: typeof fetch): Promise<DownloadedFilterLists> {
  const catalog = JSON.parse((await fetchFirst(fetchImpl, UBO_CATALOG_URLS)).text) as unknown;
  const selected = selectCatalogLists(catalog);
  const missing: string[] = [];
  const texts = await Promise.all(
    selected.map(async ({ key, urls }) => {
      try {
        const { url, text } = await fetchFirst(fetchImpl, urls);
        return await inlineIncludes(fetchImpl, url, text);
      } catch (error) {
        missing.push(key);
        console.debug(
          `[browser-pane] ad-block list ${key} unavailable: ${unknownErrorMessage(error)}`
        );
        return "";
      }
    })
  );
  if (missing.length === selected.length) {
    throw new Error(`none of the ${selected.length} filter lists could be downloaded`);
  }
  return { text: texts.join("\n"), missing };
}

/** The pinned resources file, or undefined when it cannot be fetched or its hash differs. */
export async function downloadPinnedResources(
  fetchImpl: typeof fetch,
  pin: ResourcesPin = PINNED_RESOURCES
): Promise<string | undefined> {
  try {
    const text = await (await fetchFilterListResponse(fetchImpl, pin.url)).text();
    if (createHash("sha256").update(text).digest("hex") === pin.sha256) return text;
    console.warn("[browser-pane] ad-block resources differ from the pinned hash, not loaded");
  } catch (error) {
    console.debug(`[browser-pane] ad-block resources unavailable: ${unknownErrorMessage(error)}`);
  }
  return undefined;
}
