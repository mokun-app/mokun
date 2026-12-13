import { describe, expect, it } from "vitest";

import {
  applySearchFilters,
  classifySourceHost,
  filterBySourceKind,
  parseSearchSourceKind,
  rankSimilarTo
} from "./web-search-filters.js";
import type { SearchResult } from "./web-search-types.js";

function result(url: string, title = "t"): SearchResult {
  return { title, url, snippet: title, source: "web" };
}

describe("web-search source filters", () => {
  it("parses source_kind and keeps matching hosts", () => {
    expect(parseSearchSourceKind("academic")).toBe("academic");
    expect(parseSearchSourceKind("other")).toBeUndefined();
    const kept = filterBySourceKind(
      [
        result("https://arxiv.org/abs/1"),
        result("https://example.com/blog"),
        result("https://cs.stanford.edu/paper")
      ],
      "academic"
    );
    expect(kept.map((entry) => entry.url)).toEqual([
      "https://arxiv.org/abs/1",
      "https://cs.stanford.edu/paper"
    ]);
  });

  it("ranks similar_to by shared host/path tokens", () => {
    const ranked = rankSimilarTo(
      [
        result("https://docs.example.com/guide/other", "other"),
        result("https://docs.example.com/guide/install", "install docs")
      ],
      "https://docs.example.com/guide/install"
    );
    expect(ranked[0]?.url).toBe("https://docs.example.com/guide/install");
  });
});

describe("classifySourceHost", () => {
  it("names publisher classes by host and shape, never by topic", () => {
    expect(classifySourceHost("https://pubmed.ncbi.nlm.nih.gov/123/")).toBe("academic");
    expect(classifySourceHost("https://www.nih.gov/news")).toBe("official");
    expect(classifySourceHost("https://www.bundesregierung.gv.at/x")).toBe("official");
    expect(classifySourceHost("https://digitalcommons.uri.edu/cgi/viewcontent.cgi")).toBe(
      "academic"
    );
    expect(classifySourceHost("https://journal.example.org/index.php/x/article/view/10272")).toBe(
      "academic"
    );
    expect(classifySourceHost("https://www.ox.ac.uk/research")).toBe("academic");
    expect(classifySourceHost("https://docs.example.dev/guide")).toBe("docs");
    expect(classifySourceHost("https://www.reddit.com/r/x/comments/1")).toBe("community");
    expect(classifySourceHost("https://music.youtube.com/playlist?list=1")).toBe("community");
    expect(classifySourceHost("https://example.com/blog")).toBeUndefined();
  });

  it("classifies major outlets of every region as news, whatever their language", () => {
    const outlets = [
      "https://www.lemonde.fr/international/article/2026/01/02/x.html",
      "https://www3.nhk.or.jp/news/html/20260102/k10000000.html",
      "https://elpais.com/internacional/",
      "https://www.asahi.com/articles/ASX.html",
      "https://g1.globo.com/mundo/noticia/x.ghtml",
      "https://folha.uol.com.br/mundo/",
      "https://english.alarabiya.net/News",
      "https://www.hindustantimes.com/india-news",
      "https://www.news24.com/news24/world",
      "https://www.chosun.com/international/",
      "https://www.abc.net.au/news/2026-01-02/x",
      "https://news.sky.com/story/x"
    ];
    for (const url of outlets) expect(classifySourceHost(url), url).toBe("news");
  });

  it("keeps ordinary, scholarly, official and community hosts out of news", () => {
    expect(classifySourceHost("https://example.com/news")).toBeUndefined();
    expect(classifySourceHost("https://github.com/org/repo")).toBeUndefined();
    expect(classifySourceHost("https://myblog.example.fr/actualites")).toBeUndefined();
    expect(classifySourceHost("https://notreuters.com/")).toBeUndefined();
    expect(classifySourceHost("https://nature.com/articles/x")).toBe("academic");
    expect(classifySourceHost("https://www.gov.uk/guidance")).toBe("official");
    expect(classifySourceHost("https://www.reddit.com/r/news")).toBe("community");
  });

  it("source_kind news keeps non-English outlets", () => {
    const kept = filterBySourceKind(
      [
        result("https://www.lemonde.fr/a"),
        result("https://www.nhk.or.jp/b"),
        result("https://example.com/c")
      ],
      "news"
    );
    expect(kept.map((entry) => entry.url)).toEqual([
      "https://www.lemonde.fr/a",
      "https://www.nhk.or.jp/b"
    ]);
  });
});

describe("applySearchFilters", () => {
  const hits = [result("https://a.example/1"), result("https://b.example/2")];

  it("narrows by allowed domains and says nothing when something is left", () => {
    const out = applySearchFilters(hits, { allowedDomains: ["a.example"] });
    expect(out.results.map((r) => r.url)).toEqual(["https://a.example/1"]);
    expect(out.notes).toEqual([]);
  });

  it("relaxes a filter that would leave nothing and names it", () => {
    const out = applySearchFilters(hits, { allowedDomains: ["c.example"], sourceKind: "academic" });
    expect(out.results).toHaveLength(2);
    expect(out.notes).toEqual([
      "allowed_domains matched none of the 2 results, so they are shown unfiltered",
      'source_kind "academic" matched none of the 2 results, so they are shown unfiltered'
    ]);
  });

  it("relaxes blocked domains that cover every result", () => {
    const out = applySearchFilters(hits, { blockedDomains: ["a.example", "b.example"] });
    expect(out.results).toHaveLength(2);
    expect(out.notes).toHaveLength(1);
  });

  it("has nothing to say about an empty backend answer", () => {
    expect(applySearchFilters([], { allowedDomains: ["a.example"] })).toEqual({
      results: [],
      notes: []
    });
  });
});
