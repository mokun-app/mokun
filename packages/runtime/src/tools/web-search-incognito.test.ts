import { existsSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }])
}));

import { WebSearch } from "./web-search.js";

function duckHtml(): string {
  return `<div class="result"><a rel="nofollow" class="result__a" href="https://example.com/1">Result 1</a><a class="result__snippet">Snippet 1</a></div>`;
}

describe("WebSearch cache and incognito", () => {
  afterEach(() => vi.unstubAllGlobals());

  function setup(): { search: WebSearch; cacheDir: string; fetchMock: ReturnType<typeof vi.fn> } {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(duckHtml()));
    vi.stubGlobal("fetch", fetchMock);
    const workspaceRoot = makeTempDirSync("mokun-incognito-search-");
    return {
      search: new WebSearch({ workspaceRoot, backend: "duckduckgo" }),
      cacheDir: path.join(workspaceRoot, ".mokun", "search-cache"),
      fetchMock
    };
  }

  it("leaves nothing on disk for an incognito search and answers a repeat from memory", async () => {
    const { search, cacheDir, fetchMock } = setup();

    const first = await search.search("rare symptom treatment", { incognito: true });
    const again = await search.search("rare symptom treatment", { incognito: true });

    expect(first.results).toHaveLength(1);
    expect(again.results?.[0]?.source).toBe("cache");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(existsSync(cacheDir)).toBe(false);
  });

  it("still caches a normal search on disk", async () => {
    const { search, cacheDir } = setup();

    await search.search("open source licences");

    expect(existsSync(cacheDir)).toBe(true);
  });

  it("does not read the disk cache for an incognito search", async () => {
    const { search, fetchMock } = setup();
    await search.search("shared query");

    await search.search("shared query", { incognito: true });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
