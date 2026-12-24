import { describe, expect, it } from "vitest";

import { crawlFetchGraph, extractMarkdownHttpLinks } from "./web-fetch-crawl.js";
import { runWithHopAdmission } from "../../utils/tool-call-context.js";
import { webFetchErrorPage, webFetchPageFromContent } from "./web-fetch-result.js";

describe("web-fetch crawl graph", () => {
  it("extracts absolute and same-origin relative markdown links", () => {
    const links = extractMarkdownHttpLinks(
      "[a](https://example.com/a) [b](/b) [dup](https://example.com/a)",
      "https://example.com/start"
    );
    expect(links).toEqual(["https://example.com/a", "https://example.com/b"]);
  });

  it("walks same-host links up to depth and page caps", async () => {
    const pages = await crawlFetchGraph({
      startUrls: ["https://example.com/a"],
      maxDepth: 1,
      maxPages: 3,
      sameHost: true,
      fetchUrl: async (url) => {
        if (url.endsWith("/a")) {
          return webFetchPageFromContent("[next](https://example.com/b)", url);
        }
        return webFetchPageFromContent("leaf", url);
      }
    });
    expect(pages.map((page) => page.url)).toEqual([
      "https://example.com/a",
      "https://example.com/b"
    ]);
    expect(pages[1]?.depth).toBe(1);
  });

  it("follows links of a page that starts with Error and stops at a failed fetch", async () => {
    const pages = await crawlFetchGraph({
      startUrls: ["https://example.com/a"],
      maxDepth: 1,
      maxPages: 4,
      sameHost: true,
      fetchUrl: async (url) => {
        if (url.endsWith("/a")) {
          return webFetchPageFromContent(
            "Error handling\n\n[next](https://example.com/b) [gone](https://example.com/c)",
            url
          );
        }
        if (url.endsWith("/b")) return webFetchErrorPage(url, "HTTP 404");
        return webFetchPageFromContent("leaf", url);
      }
    });
    expect(pages.map((page) => [page.url, page.failure])).toEqual([
      ["https://example.com/a", undefined],
      ["https://example.com/b", "HTTP 404"],
      ["https://example.com/c", undefined]
    ]);
  });

  it("answers a start URL the SSRF plane rejects and a fetch that throws, per page", async () => {
    const pages = await crawlFetchGraph({
      startUrls: ["http://127.0.0.1/admin", "https://example.com/boom", "https://example.com/ok"],
      maxDepth: 1,
      maxPages: 4,
      sameHost: false,
      fetchUrl: async (url) => {
        if (url.endsWith("/boom")) throw new Error("socket hang up");
        return webFetchPageFromContent("fine", url);
      }
    });
    expect(pages.map((page) => [page.url, page.failure !== undefined])).toEqual([
      ["http://127.0.0.1/admin", true],
      ["https://example.com/boom", true],
      ["https://example.com/ok", false]
    ]);
    expect(pages[1]?.failure).toContain("socket hang up");
  });

  it("judges every followed link by the call's hop admission, not the start URL", async () => {
    const fetched: string[] = [];
    const pages = await runWithHopAdmission(
      (url) => (url.includes("denied.example") ? "Denied by rule." : undefined),
      () =>
        crawlFetchGraph({
          startUrls: ["https://example.com/a"],
          maxDepth: 1,
          maxPages: 4,
          sameHost: false,
          fetchUrl: async (url) => {
            fetched.push(url);
            return webFetchPageFromContent(
              url.endsWith("/a")
                ? "[x](https://denied.example/p) [y](https://other.example/q)"
                : "leaf",
              url
            );
          }
        })
    );
    expect(fetched).toEqual(["https://example.com/a", "https://other.example/q"]);
    expect(pages).toHaveLength(2);
  });
});
