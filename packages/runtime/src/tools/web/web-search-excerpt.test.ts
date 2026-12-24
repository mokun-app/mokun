import { describe, expect, it } from "vitest";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import { parseExaResults } from "./web-search-exa.js";
import { excerptSearchResults } from "./web-search-excerpt.js";
import type { SearchResult } from "./web-search-types.js";

function result(snippet: string, url = "https://shop.example/a"): SearchResult {
  return { title: "Page", url, snippet, source: "web", publishedAt: "2026-01-02" };
}

const FILLER = "The chassis is made of aluminium and the hinge feels sturdy in daily use. ";

describe("excerptSearchResults", () => {
  it("cuts a long snippet to the part that answers the query", () => {
    const body = [
      FILLER.repeat(12),
      "The Zephyr X14 costs 749 euro at launch and dropped to 699 euro in the autumn sale.",
      FILLER.repeat(12)
    ].join("\n\n");
    const [out] = excerptSearchResults([result(body)], "Zephyr X14 price euro");
    expect(out?.snippet).toContain("699 euro");
    expect(latinEquivalentLength(out!.snippet)).toBeLessThanOrEqual(420);
    expect(out?.url).toBe("https://shop.example/a");
    expect(out?.publishedAt).toBe("2026-01-02");
  });

  it("leaves a short snippet untouched", () => {
    const input = result("A short line.");
    expect(excerptSearchResults([input], "line")[0]).toBe(input);
  });

  it("bounds a Japanese snippet by Latin-equivalent length", () => {
    const body = "このノートパソコンは軽くて持ち運びやすい。".repeat(200);
    const [out] = excerptSearchResults([result(body)], "ノートパソコン 価格");
    expect(latinEquivalentLength(out!.snippet)).toBeLessThanOrEqual(420);
    expect(out!.snippet.length).toBeLessThan(200);
  });

  it("shrinks a typical ten-result Exa payload to a few thousand characters", () => {
    const blocks = Array.from({ length: 10 }, (_, i) =>
      [
        `Title: Review ${i}`,
        `URL: https://reviews.example/${i}`,
        "Published: 2026-03-01T00:00:00.000Z",
        "Highlights:",
        (FILLER + "\n\n").repeat(25)
      ].join("\n")
    ).join("\n\n---\n\n");
    const parsed = parseExaResults(blocks, 10);
    const before = parsed.reduce((n, r) => n + r.snippet.length, 0);
    const after = excerptSearchResults(parsed, "laptop price").reduce(
      (n, r) => n + r.snippet.length,
      0
    );
    expect(before).toBeGreaterThan(15_000);
    expect(after).toBeLessThan(5_000);
  });
});

describe("excerptSearchResults cleaning", () => {
  it("keeps one entry per page and decodes doubly escaped references", () => {
    const hits: SearchResult[] = [
      {
        title: "Tom &amp;amp; Jerry",
        url: "https://a.example/x",
        snippet: "a &quot;b&quot;",
        source: "web"
      },
      { title: "again", url: "https://a.example/x/", snippet: "dup", source: "web" },
      { title: "other", url: "https://a.example/y", snippet: "c", source: "web" }
    ];
    const out = excerptSearchResults(hits, "q");
    expect(out.map((hit) => hit.url)).toEqual(["https://a.example/x", "https://a.example/y"]);
    expect(out[0]!.title).toBe("Tom & Jerry");
    expect(out[0]!.snippet).toBe('a "b"');
  });

  it("keeps image hits that share a page", () => {
    const hits: SearchResult[] = [1, 2].map((n) => ({
      title: "t",
      url: "https://a.example/gallery",
      snippet: "",
      source: "web" as const,
      imageUrl: `https://a.example/${n}.png`
    }));
    expect(excerptSearchResults(hits, "q")).toHaveLength(2);
  });
});
