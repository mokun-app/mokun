import { describe, expect, it } from "vitest";
import { BrowserPaneVisits } from "./browser-pane-visits.js";

function visited(): BrowserPaneVisits {
  const visits = new BrowserPaneVisits();
  visits.note("https://www.example.org/docs/start", "Getting started guide");
  visits.note("https://shop.example.net/cart", "Ihr Warenkorb");
  visits.note("https://example.org/blog", "Blog über Straßenbau");
  visits.note("about:blank", "");
  visits.note("chrome-error://chromewebdata/", "error");
  return visits;
}

describe("BrowserPaneVisits", () => {
  it("lists an address that starts with the query before a title word and any other hit", () => {
    const visits = visited();
    expect(visits.suggest("example.org", 8).map((page) => page.url)).toEqual([
      "https://example.org/blog",
      "https://www.example.org/docs/start"
    ]);
    expect(visits.suggest("guide", 8).map((page) => page.title)).toEqual(["Getting started guide"]);
    expect(visits.suggest("tart", 8).map((page) => page.url)).toEqual([
      "https://www.example.org/docs/start"
    ]);
  });

  it("matches without regard to case or accents, in any script", () => {
    const visits = visited();
    expect(visits.suggest("STRASSEN", 8).map((page) => page.url)).toEqual([
      "https://example.org/blog"
    ]);
    visits.note("https://example.jp/home", "東京の天気");
    expect(visits.suggest("東京", 8).map((page) => page.url)).toEqual(["https://example.jp/home"]);
  });

  it("puts the latest page first for an empty query, drops blank and error pages, and caps the answer", () => {
    const visits = visited();
    expect(visits.suggest("", 2).map((page) => page.url)).toEqual([
      "https://example.org/blog",
      "https://shop.example.net/cart"
    ]);
    expect(visits.suggest("", 8)).toHaveLength(3);
  });

  it("keeps a revisited page once, with its newest title, and stays bounded", () => {
    const visits = new BrowserPaneVisits();
    visits.note("https://a.test/", "Old title");
    visits.note("https://a.test/", "New title");
    expect(visits.suggest("a.test", 8)).toEqual([{ url: "https://a.test/", title: "New title" }]);
    for (let page = 0; page < 700; page += 1) visits.note(`https://site.test/${page}`, "");
    expect(visits.suggest("", 1000).length).toBeLessThanOrEqual(500);
    expect(visits.suggest("a.test", 8)).toEqual([]);
  });
});
