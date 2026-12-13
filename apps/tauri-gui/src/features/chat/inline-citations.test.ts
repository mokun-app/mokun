import { describe, expect, it } from "vitest";
import {
  citationChipMetrics,
  citationChipNumber,
  citationUrlsMatch,
  dedupeCitations,
  markdownWithInlineCitations
} from "./inline-citations.js";

const SOURCES = [
  { url: "https://www.nature.com/articles/x1", title: "Quantum widgets" },
  { url: "https://example.org/report" }
];

describe("markdownWithInlineCitations (Swift ChatCitationFormatter)", () => {
  it("links explicit [n] and [Sn] markers, leaving code spans and links alone", () => {
    const out = markdownWithInlineCitations(
      "Fact one [1]. Fact two [S2]. Code `a[1]` stays. Already [1](<x>) linked.",
      SOURCES
    );
    expect(out).toContain("Fact one [1](<https://www.nature.com/articles/x1>).");
    expect(out).toContain("Fact two [2](<https://example.org/report>).");
    expect(out).toContain("`a[1]`");
    expect(out).toContain("[1](<x>)");
  });

  it("ignores out-of-range and word-glued markers", () => {
    const out = markdownWithInlineCitations("See [3] and arr[1] and [[1]].", SOURCES);
    expect(out).not.toContain("[3](");
    expect(out).toContain("arr[1]");
  });

  it("strips orphan markers when there are no sources", () => {
    expect(markdownWithInlineCitations("Claim [1], more [S2] .", [])).toBe("Claim, more.");
  });

  it("auto-inserts sources on the best-matching prose line", () => {
    const text = [
      "Intro line that is long enough to be annotated here.",
      "Nature reports quantum widgets are now practical at scale.",
      "## Heading that should never carry a citation chip"
    ].join("\n");
    const out = markdownWithInlineCitations(text, [SOURCES[0]!]);
    const lines = out.split("\n");
    expect(lines[1]).toBe(
      "Nature reports quantum widgets are now practical at scale. [1](<https://www.nature.com/articles/x1>)"
    );
    expect(lines[2]).not.toContain("](<");
  });

  it("falls back to candidate order when nothing matches", () => {
    const out = markdownWithInlineCitations("A long enough sentence without any matching tokens.", [
      SOURCES[1]!
    ]);
    expect(out.endsWith(" [1](<https://example.org/report>)")).toBe(true);
  });

  it("turns bare source URLs into numbered links", () => {
    const out = markdownWithInlineCitations(
      "Read https://example.org/report/ and (https://www.nature.com/articles/x1) [2].",
      SOURCES
    );
    expect(out).toContain("Read [2](<https://example.org/report>)");
    expect(out).toContain(" [1](<https://www.nature.com/articles/x1>)");
  });
});

describe("citation chip number resolution", () => {
  it("reads digit and superscript labels, else matches the source url", () => {
    expect(citationChipNumber("2", "https://any", SOURCES)).toBe(2);
    expect(citationChipNumber("³", "https://any", SOURCES)).toBe(3);
    expect(citationChipNumber("", "https://example.org/report/", SOURCES)).toBe(2);
    expect(citationChipNumber("https://nature.com/articles/x1", SOURCES[0]!.url, SOURCES)).toBe(1);
    expect(citationChipNumber("Nature", SOURCES[0]!.url, SOURCES)).toBeNull();
    expect(citationChipNumber("", "https://unknown.test", SOURCES)).toBeNull();
  });

  it("normalizes urls like Swift CitationURLMatcher", () => {
    expect(citationUrlsMatch("https://www.A.com/p/", "https://a.com/p")).toBe(true);
    expect(citationUrlsMatch("https://a.com/p?q=1", "https://a.com/p")).toBe(false);
  });

  it("dedupes by url and keeps every source", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ url: `https://s${i % 10}.test` }));
    expect(dedupeCitations(many)).toHaveLength(10);
    expect(dedupeCitations([{ url: "https://a" }, { url: "https://a" }])).toHaveLength(1);
  });
});

describe("citationChipMetrics", () => {
  it("scales the round chip with the chat font like Swift", () => {
    const small = citationChipMetrics(3, 18);
    expect(small.diameter).toBeCloseTo(16.56);
    expect(small.digitSize).toBeCloseTo(16.56 * 0.54);
    expect(citationChipMetrics(12, 30).diameter).toBe(23);
    expect(citationChipMetrics(1, 10).diameter).toBe(14);
  });
});
