import { describe, expect, it } from "vitest";
import { citationChipMetrics, citationChipNumber, citationUrlsMatch } from "./inline-citations.js";

const SOURCES = [
  { url: "https://www.nature.com/articles/x1", title: "Quantum widgets" },
  { url: "https://example.org/report" }
];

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
