import { describe, expect, it } from "vitest";

import {
  escalateFetch,
  fetchWithPreferredEngine,
  isAccessDeniedFetchPage,
  isBlockedFetchPage,
  type WebFetchEngine
} from "./web-fetch-engine.js";
import { webFetchErrorPage, webFetchPageFromContent } from "../../web/web-fetch-result.js";

const PAGE_URL = "https://example.com/page";

function staticPage(content: string) {
  return webFetchPageFromContent(content, PAGE_URL);
}

function failedPage(failure: string) {
  return webFetchErrorPage(PAGE_URL, failure);
}

function fakeEngine(name: "donsetch" | "crawl4ai", markdown: string | null): WebFetchEngine {
  return {
    name,
    render: async () => (markdown === null ? null : { markdown, detail: `tier=1 from ${name}` })
  };
}

describe("escalateFetch triggers", () => {
  it("does not escalate a healthy static page without render_javascript", async () => {
    const page = staticPage("# Real content\n\nPlenty of body text here.");
    const result = await escalateFetch(PAGE_URL, page, { wantJs: false });
    expect(result.engine).toBeUndefined();
    expect(result.content).toContain("Real content");
  });

  it("escalates when render_javascript is requested", async () => {
    const page = staticPage("# Real content");
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: true,
      engines: [fakeEngine("donsetch", "# Rendered")]
    });
    expect(result.engine).toBe("donsetch");
    expect(result.content).toContain("Rendered");
  });

  it("escalates on the JavaScript-rendered marker", async () => {
    const page = staticPage("Error: JavaScript-rendered page. Enable a browser.");
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: false,
      engines: [fakeEngine("donsetch", "# Rendered")]
    });
    expect(result.engine).toBe("donsetch");
  });

  it("escalates on empty static content", async () => {
    const page = staticPage("   ");
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: false,
      engines: [fakeEngine("donsetch", "# Rendered")]
    });
    expect(result.engine).toBe("donsetch");
  });

  it("escalates on a Cloudflare-style bot-wall body (plenty of text, all challenge)", async () => {
    const page = staticPage(
      "Just a moment...\n\nEnable JavaScript and cookies to continue\n\n## challenge-platform overview"
    );
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: false,
      engines: [fakeEngine("donsetch", "# Real content behind the wall")]
    });
    expect(result.engine).toBe("donsetch");
    expect(result.content).toContain("Real content");
  });

  it("does not escalate a page that merely mentions a challenge term in real content", async () => {
    const page = staticPage(
      "# Cloudflare outage postmortem\n\nOur bot-mitigation group shipped a fix. Long, healthy article body follows."
    );
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: false,
      engines: [fakeEngine("donsetch", "# Rendered")]
    });
    expect(result.engine).toBeUndefined();
  });

  it("escalates a thin scanned-PDF failure to the engine (OCR path)", async () => {
    const page = failedPage(
      "PDF at https://example.com/scan.pdf yielded only 12 chars of text for a 4609 KB file — likely image-only (scanned) pages."
    );
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: false,
      engines: [fakeEngine("donsetch", "# OCR'd content")]
    });
    expect(result.engine).toBe("donsetch");
    expect(result.content).toContain("OCR'd");
  });

  it("escalates a no-text PDF failure to the engine", async () => {
    const page = failedPage("PDF at https://example.com/scan.pdf contained no extractable text.");
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: false,
      engines: [fakeEngine("donsetch", "# OCR'd content")]
    });
    expect(result.engine).toBe("donsetch");
  });

  it("escalates static HTTP 403 through donsetch tier 2", async () => {
    const page = failedPage("HTTP 403: Forbidden");
    const seen: Array<{ tier?: string }> = [];
    const engines: WebFetchEngine[] = [
      {
        name: "donsetch",
        render: async (_url, opts) => {
          seen.push({ ...(opts.donsetchTier ? { tier: opts.donsetchTier } : {}) });
          return { markdown: "# Bypassed", detail: "tier=2" };
        }
      }
    ];
    const result = await escalateFetch(PAGE_URL, page, { wantJs: false, engines });
    expect(result.engine).toBe("donsetch");
    expect(result.content).toContain("Bypassed");
    expect(seen[0]?.tier).toBe("2");
  });
});

describe("a page that only mentions a failure", () => {
  it("is not an access denial and does not escalate", async () => {
    const page = staticPage("# Status codes\n\nA denied request logs Error: HTTP 403: Forbidden.");
    expect(isAccessDeniedFetchPage(page)).toBe(false);
    expect(isBlockedFetchPage(page)).toBe(false);
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: false,
      engines: [fakeEngine("donsetch", "# Rendered")]
    });
    expect(result.engine).toBeUndefined();
  });
});

describe("escalateFetch engine chain", () => {
  it("falls back donsetch → crawl4ai when donsetch declines", async () => {
    const page = staticPage("placeholder");
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: true,
      engines: [fakeEngine("donsetch", null), fakeEngine("crawl4ai", "# From Crawl4AI")]
    });
    expect(result.engine).toBe("crawl4ai");
    expect(result.content).toContain("Crawl4AI");
    expect(result.engineDetail).toBe("tier=1 from crawl4ai");
  });

  it("returns the static page untouched when every engine declines", async () => {
    const page = staticPage("static remains");
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: true,
      engines: [fakeEngine("donsetch", null), fakeEngine("crawl4ai", null)]
    });
    expect(result.engine).toBeUndefined();
    expect(result.content).toMatch(/^static remains\n\n\[note: render_javascript was requested/);
  });

  it("adds no note when the static page escalated on its own triggers and no engine ran", async () => {
    const page = failedPage("HTTP 403: Forbidden");
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: false,
      engines: [fakeEngine("donsetch", null), fakeEngine("crawl4ai", null)]
    });
    expect(result.content).toBe("Error: HTTP 403: Forbidden");
  });

  it("caps rendered markdown at maxChars", async () => {
    const page = staticPage("placeholder");
    const result = await escalateFetch(PAGE_URL, page, {
      wantJs: true,
      maxChars: 10,
      engines: [fakeEngine("donsetch", "0123456789ABCDEF")]
    });
    expect(result.content).toBe("0123456789");
  });
});

describe("escalateFetch setting overrides", () => {
  const page = () => staticPage("placeholder");

  it("static setting never escalates", async () => {
    const result = await escalateFetch(PAGE_URL, page(), {
      wantJs: true,
      engine: "static",
      engines: [fakeEngine("donsetch", "# Rendered")]
    });
    expect(result.engine).toBeUndefined();
  });

  it("crawl4ai setting skips donsetch", async () => {
    const result = await escalateFetch(PAGE_URL, page(), {
      wantJs: true,
      engine: "crawl4ai",
      engines: [fakeEngine("donsetch", "# Donsetch"), fakeEngine("crawl4ai", "# Crawl")]
    });
    expect(result.engine).toBe("crawl4ai");
  });

  it("donsetch setting skips crawl4ai (static floor remains)", async () => {
    const result = await escalateFetch(PAGE_URL, page(), {
      wantJs: true,
      engine: "donsetch",
      engines: [fakeEngine("donsetch", null), fakeEngine("crawl4ai", "# Crawl")]
    });
    expect(result.engine).toBeUndefined();
    expect(result.content).toMatch(/^placeholder\n\n\[note: render_javascript was requested/);
  });
});

describe("escalateFetch SSRF precheck", () => {
  it("blocks private URLs before any engine subprocess", async () => {
    let rendered = false;
    const engines: WebFetchEngine[] = [
      {
        name: "donsetch",
        render: async () => {
          rendered = true;
          return { markdown: "# Rendered" };
        }
      }
    ];
    for (const url of [
      "http://127.0.0.1:8080/",
      "http://10.0.0.5/",
      "http://169.254.169.254/latest"
    ]) {
      const page = webFetchPageFromContent("placeholder", url);
      const result = await escalateFetch(url, page, { wantJs: true, engines });
      expect(rendered, url).toBe(false);
      expect(result.engine).toBeUndefined();
    }
  });
});

describe("fetchWithPreferredEngine (donsetch-first)", () => {
  const ctx = (over: Partial<Parameters<typeof fetchWithPreferredEngine>[1]> = {}) => ({
    wantJs: false,
    engine: "donsetch-first" as const,
    staticFetch: async () => {
      throw new Error("static fetch must not run in donsetch-first mode");
    },
    ...over
  });

  it("skips the static attempt entirely and serves the engine result", async () => {
    const engines: WebFetchEngine[] = [fakeEngine("donsetch", "# Chrome-true render")];
    const result = await fetchWithPreferredEngine(PAGE_URL, ctx({ engines }));
    expect(result.engine).toBe("donsetch");
    expect(result.content).toContain("Chrome-true");
  });

  it("falls back to the static path when donsetch declines", async () => {
    const engines: WebFetchEngine[] = [fakeEngine("donsetch", null)];
    const result = await fetchWithPreferredEngine(
      PAGE_URL,
      ctx({
        engines,
        staticFetch: async () => staticPage("# Static fallback")
      })
    );
    expect(result.engine).toBeUndefined();
    expect(result.content).toContain("Static fallback");
  });

  it("passes focus through to the engine", async () => {
    const seen: Array<{ focus: string | undefined; maxChars: number | undefined }> = [];
    const engines: WebFetchEngine[] = [
      {
        name: "donsetch",
        render: async (_url, opts) => {
          seen.push({ focus: opts.focus, maxChars: opts.maxChars });
          return { markdown: "# Rendered" };
        }
      }
    ];
    await fetchWithPreferredEngine(PAGE_URL, ctx({ engines, goal: "pricing tiers" }));
    expect(seen[0]?.focus).toBe("pricing tiers");
  });

  it("never runs the engine for private URLs", async () => {
    let rendered = false;
    const engines: WebFetchEngine[] = [
      {
        name: "donsetch",
        render: async () => {
          rendered = true;
          return { markdown: "# Rendered" };
        }
      }
    ];
    const result = await fetchWithPreferredEngine(
      "http://127.0.0.1:9/",
      ctx({
        engines,
        staticFetch: async () => staticPage("# Static")
      })
    );
    expect(rendered).toBe(false);
    expect(result.content).toContain("Static");
  });
});
