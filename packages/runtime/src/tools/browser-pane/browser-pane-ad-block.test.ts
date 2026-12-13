import { readdir, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import type { BrowserContext, Request, Route } from "playwright";
import { describe, expect, it, vi } from "vitest";
import { UBO_CATALOG_URLS } from "./browser-pane-ad-block-lists.js";
import {
  AD_BLOCK_ENGINE_MAX_AGE_MS,
  AD_BLOCK_RETRY_MS,
  BrowserPaneAdBlockEngines,
  enableBrowserPaneAdBlock,
  isAdBlockExempt,
  type LoadedAdBlocker
} from "./browser-pane-ad-block.js";

const STUB_RESOURCES_URL = "https://resources.example/pinned/resources.json";

// The real pin names a 180 kB file; the engine tests pin an empty library instead.
vi.mock("./browser-pane-ad-block-lists.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("./browser-pane-ad-block-lists.js")>();
  return {
    ...original,
    downloadPinnedResources: (fetchImpl: typeof fetch) =>
      original.downloadPinnedResources(fetchImpl, {
        url: "https://resources.example/pinned/resources.json",
        sha256: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a"
      })
  };
});

const lib = await import("@ghostery/adblocker-playwright");

const CATALOG_URL = UBO_CATALOG_URLS[0]!;
const DEFAULT_LIST = "https://lists.example/ubo/filters.txt";
const REGIONAL_LIST = "https://regional.example/de.txt";
const ANNOYANCE_LIST = "https://lists.example/annoyances.txt";

/** A uBO-shaped catalog: one default list, one regional list (off, but every region loads), one annoyance list (off). */
const CATALOG = JSON.stringify({
  "ublock-filters": {
    content: "filters",
    group: "default",
    contentURL: [DEFAULT_LIST, "assets/ublock/filters.txt"]
  },
  "DEU-0": { content: "filters", group: "regions", off: true, contentURL: REGIONAL_LIST },
  "ublock-annoyances": {
    content: "filters",
    group: "annoyances",
    off: true,
    contentURL: ANNOYANCE_LIST
  }
});

/** URL → body (or HTTP status); a fresh Response per call. */
function web(routes: Record<string, string | number>) {
  const fetchImpl = vi.fn(async (input: string | URL | globalThis.Request) => {
    const url = String(input);
    if (url === STUB_RESOURCES_URL) return new Response("{}");
    const body = routes[url];
    if (typeof body === "string") return new Response(body);
    return new Response("", { status: body ?? 404 });
  });
  return fetchImpl as unknown as typeof fetch & typeof fetchImpl;
}

function listWeb(defaultRules: string, regionalRules = "||regional-ads.example^") {
  return web({
    [CATALOG_URL]: CATALOG,
    [DEFAULT_LIST]: defaultRules,
    [REGIONAL_LIST]: regionalRules,
    [ANNOYANCE_LIST]: "||annoyance.example^"
  });
}

function calledUrls(fetchImpl: { mock: { calls: unknown[][] } }): string[] {
  return fetchImpl.mock.calls.map((call) => String(call[0]));
}

function blocks(loaded: LoadedAdBlocker | null, url: string): boolean {
  if (!loaded) throw new Error("no engine");
  return loaded.blocker.match(
    lib.Request.fromRawDetails({ url, type: "script", sourceUrl: "https://news.example/" })
  ).match;
}

const cacheName = `ad-block-engine-${lib.ENGINE_VERSION}-ubo-lists.bin`;

async function writeCachedEngine(dir: string, rule: string, ageMs: number): Promise<string> {
  const file = path.join(dir, cacheName);
  await writeFile(file, lib.PlaywrightBlocker.parse(rule).serialize());
  const when = new Date(Date.now() - ageMs);
  await utimes(file, when, when);
  return file;
}

function fakeRequest(input: {
  url: string;
  pageUrl: string;
  type?: string;
  navigation?: boolean;
  topFrame?: boolean;
  frameless?: boolean;
}): Request {
  const page = { url: () => input.pageUrl };
  const top = { url: () => input.pageUrl, parentFrame: () => null, page: () => page };
  const frame = input.topFrame
    ? top
    : { url: () => input.pageUrl, parentFrame: () => top, page: () => page };
  return {
    url: () => input.url,
    resourceType: () => input.type ?? "script",
    isNavigationRequest: () => input.navigation ?? false,
    frame: () => {
      if (input.frameless)
        throw new Error("Service Worker requests do not have an associated frame.");
      return frame;
    }
  } as unknown as Request;
}

function fakeRoute(request: Request) {
  return {
    request: () => request,
    abort: vi.fn(async () => undefined),
    fallback: vi.fn(async () => undefined),
    fulfill: vi.fn(async () => undefined)
  };
}

function fakeContext() {
  const route = vi.fn(
    async (_pattern: string, _handler: (route: Route) => Promise<void>) => undefined
  );
  const context = { route, pages: () => [], on: vi.fn() };
  return { context: context as unknown as BrowserContext, route };
}

describe("BrowserPaneAdBlockEngines", () => {
  it("builds from uBO's catalog (defaults + every region, no annoyances) and reuses the cache offline", async () => {
    const cacheDir = await makeTempDir("mokun-adblock-");
    const fetchImpl = listWeb("||ads.example^");
    const first = await new BrowserPaneAdBlockEngines({ cacheDir, fetchImpl }).get();
    expect(blocks(first, "https://ads.example/banner.js")).toBe(true);
    expect(blocks(first, "https://regional-ads.example/banner.js")).toBe(true);
    expect(blocks(first, "https://cdn.example/app.js")).toBe(false);
    expect(calledUrls(fetchImpl)).not.toContain(ANNOYANCE_LIST);
    expect(calledUrls(fetchImpl)).toContain(STUB_RESOURCES_URL);

    const offline = web({});
    const second = await new BrowserPaneAdBlockEngines({ cacheDir, fetchImpl: offline }).get();
    expect(blocks(second, "https://regional-ads.example/banner.js")).toBe(true);
    expect(offline).not.toHaveBeenCalled();
  });

  it("applies the lists' !#if blocks for desktop Chromium", async () => {
    const cacheDir = await makeTempDir("mokun-adblock-");
    const rules = [
      "!#if env_mobile",
      "||mobile-only.example^",
      "!#endif",
      "!#if !cap_html_filtering",
      "||without-html-filtering.example^",
      "!#endif",
      "!#if env_chromium",
      "||chromium-only.example^",
      "!#endif"
    ].join("\n");
    const loaded = await new BrowserPaneAdBlockEngines({
      cacheDir,
      fetchImpl: listWeb(rules)
    }).get();
    expect(blocks(loaded, "https://mobile-only.example/a.js")).toBe(false);
    expect(blocks(loaded, "https://without-html-filtering.example/a.js")).toBe(true);
    expect(blocks(loaded, "https://chromium-only.example/a.js")).toBe(true);
  });

  it("serves a stale engine at once, rebuilds it in the background and drops old engine files", async () => {
    const cacheDir = await makeTempDir("mokun-adblock-");
    await writeCachedEngine(cacheDir, "||old-ads.example^", AD_BLOCK_ENGINE_MAX_AGE_MS + 60_000);
    await writeFile(
      path.join(cacheDir, `ad-block-engine-${lib.ENGINE_VERSION}.bin`),
      "older list source"
    );
    const engines = new BrowserPaneAdBlockEngines({
      cacheDir,
      fetchImpl: listWeb("||new-ads.example^")
    });

    expect(blocks(await engines.get(), "https://old-ads.example/a.js")).toBe(true);
    await engines.idle();
    const refreshed = await engines.get();
    expect(blocks(refreshed, "https://new-ads.example/a.js")).toBe(true);
    expect(blocks(refreshed, "https://old-ads.example/a.js")).toBe(false);
    expect(await readdir(cacheDir)).toEqual([cacheName]);
  });

  it("keeps a fresh cache without touching the network", async () => {
    const cacheDir = await makeTempDir("mokun-adblock-");
    await writeCachedEngine(cacheDir, "||ads.example^", 60_000);
    const fetchImpl = web({});
    const engines = new BrowserPaneAdBlockEngines({ cacheDir, fetchImpl });
    expect(blocks(await engines.get(), "https://ads.example/a.js")).toBe(true);
    await engines.idle();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("serves a partial engine when a list is out of reach and marks it stale after the retry window", async () => {
    const cacheDir = await makeTempDir("mokun-adblock-");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    const now = Date.now();
    const fetchImpl = web({
      [CATALOG_URL]: CATALOG,
      [DEFAULT_LIST]: "||ads.example^",
      [REGIONAL_LIST]: 503
    });
    const loaded = await new BrowserPaneAdBlockEngines({
      cacheDir,
      fetchImpl,
      now: () => now
    }).get();
    expect(blocks(loaded, "https://ads.example/a.js")).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/missing.*DEU-0/));
    const { mtimeMs } = await stat(path.join(cacheDir, cacheName));
    expect(Math.abs(mtimeMs - (now - AD_BLOCK_ENGINE_MAX_AGE_MS + AD_BLOCK_RETRY_MS))).toBeLessThan(
      1_000
    );
    warn.mockRestore();
    debug.mockRestore();
  });

  it("fails open when the catalog is out of reach and tries again after the retry window", async () => {
    const cacheDir = await makeTempDir("mokun-adblock-");
    const fetchImpl = web(Object.fromEntries(UBO_CATALOG_URLS.map((url) => [url, 503])));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let now = Date.now();
    const engines = new BrowserPaneAdBlockEngines({ cacheDir, fetchImpl, now: () => now });
    const catalogCalls = () =>
      calledUrls(fetchImpl).filter((url) => UBO_CATALOG_URLS.includes(url)).length;
    expect(await engines.get()).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/HTTP 503/));
    expect(catalogCalls()).toBe(UBO_CATALOG_URLS.length);

    expect(await engines.get()).toBeNull();
    expect(catalogCalls()).toBe(UBO_CATALOG_URLS.length);
    now += AD_BLOCK_RETRY_MS + 1;
    expect(await engines.get()).toBeNull();
    expect(catalogCalls()).toBe(UBO_CATALOG_URLS.length * 2);
    warn.mockRestore();
  });
});

describe("isAdBlockExempt", () => {
  it("never filters the top-level document, a page on the user's machine or a frameless request", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    expect(
      isAdBlockExempt(
        fakeRequest({
          url: "https://news.example/",
          pageUrl: "https://news.example/",
          navigation: true,
          topFrame: true
        })
      )
    ).toBe(true);
    expect(
      isAdBlockExempt(
        fakeRequest({ url: "https://ads.example/a.js", pageUrl: "http://localhost:5173/" })
      )
    ).toBe(true);
    expect(
      isAdBlockExempt(
        fakeRequest({ url: "https://ads.example/a.js", pageUrl: "https://shop.test/" })
      )
    ).toBe(true);
    expect(
      isAdBlockExempt(
        fakeRequest({
          url: "https://ads.example/a.js",
          pageUrl: "https://news.example/",
          frameless: true
        })
      )
    ).toBe(true);
    debug.mockRestore();
  });

  it("filters subresources and sub-frame documents of remote pages", () => {
    expect(
      isAdBlockExempt(
        fakeRequest({ url: "https://ads.example/a.js", pageUrl: "https://news.example/" })
      )
    ).toBe(false);
    expect(
      isAdBlockExempt(
        fakeRequest({
          url: "https://ads.example/frame.html",
          pageUrl: "https://news.example/",
          type: "document",
          navigation: true
        })
      )
    ).toBe(false);
  });
});

describe("enableBrowserPaneAdBlock", () => {
  async function engineWith(rule: string): Promise<LoadedAdBlocker> {
    return { blocker: lib.PlaywrightBlocker.parse(rule), lib };
  }

  it("routes every request of the context and blocks ads on remote pages only", async () => {
    const loaded = await engineWith("||ads.example^");
    const engines = { get: async () => loaded } as unknown as BrowserPaneAdBlockEngines;
    const { context, route } = fakeContext();
    await enableBrowserPaneAdBlock(context, engines, 1_000);
    expect(route).toHaveBeenCalledWith("**/*", expect.any(Function));
    const handler = route.mock.calls[0]![1];

    const ad = fakeRoute(
      fakeRequest({ url: "https://ads.example/a.js", pageUrl: "https://news.example/" })
    );
    await handler(ad as unknown as Route);
    expect(ad.abort).toHaveBeenCalledWith("blockedbyclient");

    const content = fakeRoute(
      fakeRequest({ url: "https://cdn.example/app.js", pageUrl: "https://news.example/" })
    );
    await handler(content as unknown as Route);
    expect(content.fallback).toHaveBeenCalled();

    const ownApp = fakeRoute(
      fakeRequest({ url: "https://ads.example/a.js", pageUrl: "http://localhost:3000/" })
    );
    await handler(ownApp as unknown as Route);
    expect(ownApp.fallback).toHaveBeenCalled();
    expect(ownApp.abort).not.toHaveBeenCalled();
  });

  it("opens unfiltered when the engine is late and attaches once it arrives", async () => {
    let deliver: (value: LoadedAdBlocker) => void = () => undefined;
    const late = new Promise<LoadedAdBlocker>((resolve) => {
      deliver = resolve;
    });
    const engines = { get: () => late } as unknown as BrowserPaneAdBlockEngines;
    const { context, route } = fakeContext();
    await enableBrowserPaneAdBlock(context, engines, 5);
    expect(route).not.toHaveBeenCalled();
    deliver(await engineWith("||ads.example^"));
    await vi.waitFor(() => expect(route).toHaveBeenCalledWith("**/*", expect.any(Function)));
  });

  it("leaves the context alone when no engine could be loaded", async () => {
    const engines = { get: async () => null } as unknown as BrowserPaneAdBlockEngines;
    const { context, route } = fakeContext();
    await enableBrowserPaneAdBlock(context, engines, 1_000);
    expect(route).not.toHaveBeenCalled();
  });
});
