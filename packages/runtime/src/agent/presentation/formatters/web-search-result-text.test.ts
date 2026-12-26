import { describe, expect, it } from "vitest";
import { webSearchResultText } from "./web-search-result-text.js";

const HIT = {
  title: "Alpha",
  url: "https://example.com/a",
  snippet: "About alpha",
  source: "web" as const
};

describe("webSearchResultText", () => {
  it("says why a search came back empty instead of a bare list", () => {
    const text = webSearchResultText(
      {
        success: true,
        results: [],
        totalResults: 0,
        query: "q",
        emptyNote: "1 of 2 search engines did not answer."
      },
      undefined
    );
    expect(JSON.parse(text)).toEqual({
      success: true,
      results: [],
      totalResults: 0,
      note: "1 of 2 search engines did not answer."
    });
  });

  it("passes a failure through and sends hits as a plain list", () => {
    const failure = { success: false, error: "Web search failed: offline" };
    expect(JSON.parse(webSearchResultText(failure, undefined))).toEqual(failure);
    const hits = webSearchResultText(
      { success: true, results: [HIT], totalResults: 1, query: "q" },
      undefined
    );
    expect(JSON.parse(hits)).toEqual([HIT]);
  });

  it("writes hits in the tabular form when a TOON delimiter is set", () => {
    const text = webSearchResultText(
      { success: true, results: [HIT], totalResults: 1, query: "q" },
      ","
    );
    expect(text).toContain("Alpha");
    expect(text.trim().startsWith("[")).toBe(true);
  });
});
