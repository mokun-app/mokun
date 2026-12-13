import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  downloadFilterLists,
  downloadPinnedResources,
  PINNED_RESOURCES,
  selectCatalogLists,
  UBO_CATALOG_URLS
} from "./browser-pane-ad-block-lists.js";

const CATALOG_URL = UBO_CATALOG_URLS[0]!;

/** URL → body (or HTTP status); a fresh Response per call. */
function web(routes: Record<string, string | number>) {
  const fetchImpl = vi.fn(async (input: string | URL | globalThis.Request) => {
    const body = routes[String(input)];
    if (typeof body === "string") return new Response(body);
    return new Response("", { status: body ?? 404 });
  });
  return fetchImpl as unknown as typeof fetch & typeof fetchImpl;
}

describe("selectCatalogLists", () => {
  it("takes uBO's default lists and every region, CDN mirrors first, https only", () => {
    const lists = selectCatalogLists({
      "assets.json": { content: "internal", contentURL: "https://a.example/assets.json" },
      "ublock-filters": {
        content: "filters",
        group: "default",
        contentURL: ["https://origin.example/filters.txt", "assets/ublock/filters.txt"],
        cdnURLs: ["https://cdn.example/filters.txt", "https://origin.example/filters.txt"]
      },
      "plowe-0": {
        content: "filters",
        group: "multipurpose",
        contentURL: "https://hosts.example/list"
      },
      "FRA-0": {
        content: "filters",
        group: "regions",
        off: true,
        contentURL: "https://fr.example/liste.txt"
      },
      "ublock-annoyances": {
        content: "filters",
        group: "annoyances",
        off: true,
        contentURL: "https://a.example/x.txt"
      },
      "adguard-mobile": {
        content: "filters",
        group: "ads",
        off: true,
        contentURL: "https://a.example/m.txt"
      },
      "local-only": { content: "filters", group: "default", contentURL: "assets/local.txt" }
    });
    expect(lists).toEqual([
      {
        key: "ublock-filters",
        urls: ["https://cdn.example/filters.txt", "https://origin.example/filters.txt"]
      },
      { key: "plowe-0", urls: ["https://hosts.example/list"] },
      { key: "FRA-0", urls: ["https://fr.example/liste.txt"] }
    ]);
  });

  it("rejects a catalog that is not an object", () => {
    expect(() => selectCatalogLists("nope")).toThrow(/not an object/);
  });
});

describe("downloadFilterLists", () => {
  const catalog = (entries: Record<string, unknown>) => JSON.stringify(entries);

  it("falls back across mirrors, skips HTML answers and inlines same-origin includes where they stand", async () => {
    const fetchImpl = web({
      [CATALOG_URL]: catalog({
        main: {
          content: "filters",
          group: "default",
          contentURL: "https://origin.example/f/main.txt",
          cdnURLs: ["https://cdn.example/f/main.txt", "https://portal.example/f/main.txt"]
        }
      }),
      "https://cdn.example/f/main.txt": 500,
      "https://portal.example/f/main.txt": "<!doctype html><title>Sign in to Wi-Fi</title>",
      "https://origin.example/f/main.txt": [
        "||top.example^",
        "!#if env_chromium",
        "!#include part.txt",
        "!#endif",
        "!#include https://elsewhere.example/evil.txt"
      ].join("\n"),
      "https://origin.example/f/part.txt": "||part.example^"
    });
    const { text, missing } = await downloadFilterLists(fetchImpl);
    expect(missing).toEqual([]);
    expect(text.split("\n")).toEqual([
      "||top.example^",
      "!#if env_chromium",
      "||part.example^",
      "!#endif",
      "! skipped cross-origin include: https://elsewhere.example/evil.txt"
    ]);
    expect(fetchImpl).not.toHaveBeenCalledWith(
      "https://elsewhere.example/evil.txt",
      expect.anything()
    );
  });

  it("reports lists no mirror delivers and throws only when every list is out of reach", async () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    const entries = {
      a: { content: "filters", group: "default", contentURL: "https://a.example/a.txt" },
      b: { content: "filters", group: "regions", off: true, contentURL: "https://b.example/b.txt" }
    };
    const partial = await downloadFilterLists(
      web({ [CATALOG_URL]: catalog(entries), "https://a.example/a.txt": "||a.example^" })
    );
    expect(partial).toEqual({ text: "||a.example^\n", missing: ["b"] });
    await expect(downloadFilterLists(web({ [CATALOG_URL]: catalog(entries) }))).rejects.toThrow(
      /none of the 2 filter lists/
    );
    debug.mockRestore();
  });

  it("tries the catalog's mirrors in order", async () => {
    const fetchImpl = web({ [CATALOG_URL]: 503, [UBO_CATALOG_URLS[1]!]: catalog({}) });
    await expect(downloadFilterLists(fetchImpl)).rejects.toThrow(/none of the 0 filter lists/);
    expect(fetchImpl.mock.calls.map((call) => String(call[0]))).toEqual(
      UBO_CATALOG_URLS.slice(0, 2)
    );
  });
});

describe("downloadPinnedResources", () => {
  const pin = {
    url: "https://pinned.example/resources.json",
    sha256: createHash("sha256").update('{"scriptlets":[]}').digest("hex")
  };
  const serving = (body: string) => (async () => new Response(body)) as unknown as typeof fetch;

  it("returns the file whose hash matches the pin", async () => {
    expect(await downloadPinnedResources(serving('{"scriptlets":[]}'), pin)).toBe(
      '{"scriptlets":[]}'
    );
  });

  it("serves without resources when the body differs or the fetch fails", async () => {
    expect(await downloadPinnedResources(serving('{"scriptlets":[{"body":"x"}]}'), pin)).toBe(
      undefined
    );
    const failing = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    expect(await downloadPinnedResources(failing, pin)).toBeUndefined();
  });

  it("names a commit, not a branch", () => {
    expect(PINNED_RESOURCES.url).toMatch(/\/adblocker\/[0-9a-f]{40}\//);
  });
});
