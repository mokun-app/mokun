import { describe, expect, it } from "vitest";

import { formatToon, padToonRows } from "../../../agent/presentation/formatters/toon-formatters.js";
import { DEEP_RESEARCH_MAX_TOTAL_FETCHES } from "./deep-research-round-control.js";
import { webFetchErrorPage, webFetchPageFromContent } from "../../web/web-fetch-result.js";
import {
  extractSearchResultUrls,
  fetchWithPrefetchCache,
  PREFETCH_CACHE_MAX,
  resetPrefetchCacheForTests
} from "./web-prefetch-cache.js";

const RESULTS = [
  { title: "A", url: "https://a.example/x", snippet: "Kurzer Text ohne Komma", source: "web" },
  { title: "B", url: "https://b.example/y,z", snippet: "true", source: "web" }
];

describe("extractSearchResultUrls", () => {
  it("reads JSON result arrays", () => {
    expect(extractSearchResultUrls(JSON.stringify(RESULTS))).toEqual([
      "https://a.example/x",
      "https://b.example/y,z"
    ]);
  });

  it.each([",", "\t", "|"])(
    "reads TOON tables with delimiter %j by column, not by regex",
    (delim) => {
      expect(extractSearchResultUrls(formatToon(padToonRows(RESULTS), delim))).toEqual([
        "https://a.example/x",
        "https://b.example/y,z"
      ]);
    }
  );

  it("falls back to plain URLs in prose", () => {
    expect(extractSearchResultUrls("See https://c.example/page. Done")).toEqual([
      "https://c.example/page"
    ]);
  });
});

describe("prefetch cache sizing", () => {
  it("holds every page one deep_research run may read", () => {
    expect(PREFETCH_CACHE_MAX).toBeGreaterThanOrEqual(DEEP_RESEARCH_MAX_TOTAL_FETCHES);
  });
});

describe("fetchWithPrefetchCache failure handling", () => {
  it("caches a page that merely starts with the word Error, never a failed fetch", async () => {
    resetPrefetchCacheForTests();
    let calls = 0;
    const page = (url: string) => {
      calls += 1;
      return Promise.resolve(
        url.endsWith("/go")
          ? webFetchPageFromContent("Error handling in Go\n\nErrors are values.", url)
          : webFetchErrorPage(url, "HTTP 500")
      );
    };
    await fetchWithPrefetchCache("/ws", "https://a.test/go", page);
    await fetchWithPrefetchCache("/ws", "https://a.test/go", page);
    expect(calls).toBe(1);
    await fetchWithPrefetchCache("/ws", "https://a.test/bad", page);
    await fetchWithPrefetchCache("/ws", "https://a.test/bad", page);
    expect(calls).toBe(3);
    resetPrefetchCacheForTests();
  });
});
