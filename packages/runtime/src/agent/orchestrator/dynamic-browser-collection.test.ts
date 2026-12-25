import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { findBrowserCollectionTools } from "./dynamic-browser-collection.js";
import {
  buildDynamicBrowserEvaluateScript,
  DYNAMIC_BROWSER_ITEM_SELECTORS,
  DYNAMIC_BROWSER_PERMALINK_RE_SOURCE
} from "./dynamic-browser-evaluate-script.js";

describe("dynamic-browser-collection heuristics (Phase 3)", () => {
  it("exposes generic item selectors without social-network brand paths", () => {
    const joined = DYNAMIC_BROWSER_ITEM_SELECTORS.join("\n");
    expect(joined).toMatch(/role='article'/);
    expect(joined).toMatch(/role='listitem'/);
    expect(joined).not.toMatch(/\/i\/web\/post\//);
    expect(joined.toLowerCase()).not.toMatch(/pixelfed|twitter|instagram|mastodon/);
  });

  it("uses a generic permalink regex that matches feed item path segments", () => {
    const re = new RegExp(DYNAMIC_BROWSER_PERMALINK_RE_SOURCE, "i");
    expect(re.test("/p/user/1")).toBe(true);
    expect(re.test("/posts/42")).toBe(true);
    expect(re.test("/status/99")).toBe(true);
    expect(re.test("/entry/abc")).toBe(true);
    expect(re.test("/about/team")).toBe(false);
    // Nested paths that contain a generic /post/ segment still match — that is
    // intentional; brand-specific *selectors* (a[href*='/i/web/post/']) are gone.
    expect(re.test("/i/web/post/1")).toBe(true);
  });

  it("embeds the same generic selectors into the evaluate script", () => {
    const script = buildDynamicBrowserEvaluateScript(25);
    expect(script).toContain("[role='listitem']");
    expect(script).not.toContain("/i/web/post/");
    expect(script.toLowerCase()).not.toMatch(/pixelfed|twitter|instagram/);
    expect(script).toContain(DYNAMIC_BROWSER_PERMALINK_RE_SOURCE);
  });

  it("finds navigate/evaluate tools by generic browser suffixes", () => {
    expect(
      findBrowserCollectionTools([
        "mcp_playwright_browser_navigate",
        "mcp_playwright_browser_evaluate"
      ])
    ).toEqual({
      navigate: "mcp_playwright_browser_navigate",
      evaluate: "mcp_playwright_browser_evaluate"
    });
  });

  it.each([
    ["Latin", "Likes 24 Comments 0 Shares 1"],
    ["Cyrillic", "Нравится 24 Комментарии 0 Поделились 1"],
    ["CJK", "いいね 24 コメント 0 共有 1"]
  ])("reads positional counts without a word table (%s)", async (_script, label) => {
    const fakeNode = (index: number) => ({
      matches: () => false,
      querySelector: (selector: string) =>
        selector === "a[href]" ? { getAttribute: () => `/p/${index}`, textContent: "t" } : null,
      innerText: `${label} ${index}`,
      textContent: `${label} ${index}`
    });
    const nodes = [1, 2, 3].map(fakeNode);
    const sandbox = {
      document: {
        body: { scrollHeight: 1 },
        title: "page",
        querySelectorAll: (selector: string) => (selector === "article" ? nodes : [])
      },
      window: { scrollTo: () => undefined },
      location: { href: "https://example.test/feed" },
      URL,
      setTimeout: (fn: () => void) => {
        fn();
        return 0;
      }
    };
    const run = vm.runInNewContext(
      `(${buildDynamicBrowserEvaluateScript(5)})`,
      sandbox
    ) as () => Promise<{
      records: Array<{ metrics: Record<string, number> }>;
    }>;
    const { records } = await run();
    expect(records).toHaveLength(3);
    expect(records[0]?.metrics).toEqual({ likes: 24, comments: 0, shares: 1 });
  });
});
