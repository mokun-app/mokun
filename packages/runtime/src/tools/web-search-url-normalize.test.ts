import { describe, expect, it } from "vitest";

import { canonicalSourceKey, sourceSiteKey } from "./web-search-url-normalize.js";

describe("canonicalSourceKey", () => {
  it("treats protocol, www, trailing slash, fragment and tracking params as one page", () => {
    const key = canonicalSourceKey("https://example.com/a");
    expect(canonicalSourceKey("http://www.Example.com/a/?utm_source=x&fbclid=1#top")).toBe(key);
    expect(canonicalSourceKey("https://example.com/a?id=2")).not.toBe(key);
  });
});

describe("sourceSiteKey", () => {
  it("groups subdomains under the registrable domain", () => {
    expect(sourceSiteKey("https://blog.example.com/x")).toBe("example.com");
    expect(sourceSiteKey("https://news.bbc.co.uk/x")).toBe("bbc.co.uk");
    expect(sourceSiteKey("https://www.example.de/")).toBe("example.de");
  });
});
