import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { splitDualChannelTrailer } from "../../../agent/airlock/dual-channel.js";
import { faviconDataUrl } from "../../browser-pane/browser-pane-favicon-image.js";
import {
  webFetchErrorPage,
  webFetchPageFromContent,
  type WebFetchPageResult
} from "../../web/web-fetch-result.js";

const escalations: string[] = [];

vi.mock("./web-fetch-engine.js", () => ({
  escalateFetch: async (url: string, page: WebFetchPageResult) => {
    if (page.failure !== undefined || page.content.startsWith("WALL")) return page;
    escalations.push(url);
    return { ...page, content: `RENDERED ${url}`, engine: "donsetch" };
  },
  isBlockedFetchPage: (page: { content: string }) => page.content.startsWith("WALL"),
  fetchWithPreferredEngine: async (
    _url: string,
    ctx: { staticFetch: () => Promise<WebFetchPageResult> }
  ) => ctx.staticFetch()
}));

const { handleWebFetch } = await import("./web-fetch-handler.js");
const { resetPrefetchCacheForTests } = await import("./web-prefetch-cache.js");

function makeDeps(workspaceRoot: string) {
  const fetchCalls: string[] = [];
  return {
    fetchCalls,
    deps: {
      workspaceRoot,
      webSearch: {
        search: async () => "[]",
        fetchUrl: async (url: string) => {
          fetchCalls.push(url);
          return webFetchPageFromContent(`STATIC ${url}`, url);
        }
      }
    }
  };
}

afterEach(() => {
  escalations.length = 0;
  resetPrefetchCacheForTests();
});

describe("handleWebFetch crawl", () => {
  it("labels a blocked page and advises on a failed one like a plain fetch", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const deps = {
      workspaceRoot: root,
      webSearch: {
        search: async () => "[]",
        fetchUrl: async (url: string) =>
          url.endsWith("/wall")
            ? webFetchPageFromContent("WALL just a challenge", url)
            : webFetchErrorPage(url, "HTTP 404: Not Found")
      }
    };
    const out = await handleWebFetch(
      root,
      { urls: ["https://crawl.example/wall", "https://crawl.example/gone"], crawl_depth: 1 },
      deps
    );
    expect(out).toContain("[blocked:");
    expect(out).toContain("do not retry this URL");
    expect(out).not.toContain("=== https://crawl.example/wall (depth 0) ===\nWALL");
  });
});

describe("handleWebFetch session cache", () => {
  it("serves an engine-rendered page again without refetching or re-rendering", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const { deps, fetchCalls } = makeDeps(root);
    const url = "https://render.example/page";

    const first = await handleWebFetch(root, { url, goal: "facts" }, deps);
    const second = await handleWebFetch(root, { url, goal: "other facts" }, deps);

    expect(first).toContain(`RENDERED ${url}`);
    expect(second).toContain(`RENDERED ${url}`);
    expect(fetchCalls).toEqual([url]);
    expect(escalations).toEqual([url]);
  });

  it("never caches authed fetches", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const { deps, fetchCalls } = makeDeps(root);
    const url = "https://render.example/private";
    const args = { url, headers: { authorization: "Bearer test" } };

    await handleWebFetch(root, args, deps);
    await handleWebFetch(root, args, deps);

    expect(fetchCalls).toEqual([url, url]);
    expect(escalations).toEqual([url, url]);
  });

  it("explains that only url/urls name a page", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const { deps } = makeDeps(root);
    const result = await handleWebFetch(
      root,
      { goal: "track listing", use_crawl4ai: true, fields: ["track listing"] },
      deps
    );
    expect(result).toMatch(/requires `url`/);
    expect(result).toMatch(/never name one/);
  });
});

describe("handleWebFetch notes_path", () => {
  it("reads the page but writes no notes outside .mokun/research", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const { deps, fetchCalls } = makeDeps(root);
    const result = await handleWebFetch(
      root,
      { url: "https://example.test/a", notes_path: ".github/workflows/ci.md" },
      deps
    );
    expect(fetchCalls).toEqual(["https://example.test/a"]);
    expect(result).toMatch(/\[notes_path not used: .*\.mokun\/research\//);
    expect(existsSync(path.join(root, ".github"))).toBe(false);
  });

  it("names the research path a bare notes file name resolved to", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const { deps } = makeDeps(root);
    const result = await handleWebFetch(
      root,
      { url: "https://example.test/f", notes_path: "laptop-quellen.md" },
      deps
    );
    expect(result).toContain("[Research notes: .mokun/research/laptop-quellen.md]");
    expect(existsSync(path.join(root, ".mokun/research/laptop-quellen.md"))).toBe(true);
  });

  it("accepts a .md notes_path inside .mokun/research", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const { deps } = makeDeps(root);
    const result = await handleWebFetch(
      root,
      { url: "https://example.test/b", notes_path: ".mokun/research/topic.md" },
      deps
    );
    expect(result).toContain("[Research notes: .mokun/research/topic.md]");
    expect(existsSync(path.join(root, ".mokun/research/topic.md"))).toBe(true);
  });

  it("writes nothing into a project when the call names no notes file", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const { deps } = makeDeps(root);
    const one = await handleWebFetch(root, { url: "https://example.test/c" }, deps);
    const two = await handleWebFetch(
      root,
      { urls: ["https://example.test/d", "https://example.test/e"] },
      deps
    );
    expect(one).toMatch(/https:\/\/example\.test\/c$/);
    expect(two).not.toMatch(/research notes|refetch/i);
    expect(existsSync(path.join(root, ".mokun"))).toBe(false);
  });

  it("keeps every read in a chat's own folder", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const { deps } = makeDeps(root);
    const result = await handleWebFetch(
      root,
      { url: "https://example.test/f" },
      { ...deps, deliverableScope: { sessionId: "chat-1" } }
    );
    expect(result).toContain("[Research notes: .mokun/research/notes.md]");
    expect(readFileSync(path.join(root, ".mokun/research/notes.md"), "utf8")).toContain(
      "https://example.test/f"
    );
  });
});

describe("handleWebFetch page icons", () => {
  const png = new Uint8Array(16);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const icon = faviconDataUrl(png)!;

  it("asks for the icon of loaded pages only and declares one per site", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const asked: string[] = [];
    const deps = {
      workspaceRoot: root,
      webSearch: {
        search: async () => "[]",
        fetchUrl: async (url: string) =>
          url.includes("gone")
            ? webFetchErrorPage(url, "HTTP 404")
            : url.includes("wall")
              ? webFetchPageFromContent("WALL access denied", url)
              : webFetchPageFromContent(`# Page\n\nText of ${url}`, url),
        favicon: async (page: WebFetchPageResult) => {
          asked.push(page.finalUrl);
          return icon;
        }
      }
    };
    const urls = [
      "https://wiki.example.org/a",
      "https://wiki.example.org/b",
      "https://gone.example.net/x",
      "https://wall.example.com/y"
    ];
    const output = await handleWebFetch(root, { urls }, deps);
    expect(asked.sort()).toEqual(["https://wiki.example.org/a", "https://wiki.example.org/b"]);
    expect(splitDualChannelTrailer(output).channel?.sources).toEqual([
      { url: "https://wiki.example.org/a", favicon: icon }
    ]);
  });

  it("adds no channel when no page has an icon", async () => {
    const root = await makeTempDir("mokun-webfetch-");
    const { deps } = makeDeps(root);
    const output = await handleWebFetch(root, { url: "https://example.org/" }, deps);
    expect(splitDualChannelTrailer(output).channel).toBeNull();
  });
});
