/**
 * SSRF tests for safeFetch / fetchUrl: every URL in a redirect chain must be
 * re-validated, so a public URL cannot 302 its way to a private IP, loopback,
 * or cloud metadata endpoint.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }])
}));

import {
  MAX_REDIRECT_HOPS,
  decodeDuckDuckGoUrl,
  filterByDomains,
  filterByRecency,
  formatHtmlSkeleton,
  looksLikeJsShell,
  looksLikeThinMarkdown,
  parseExaResults,
  resolveSearchPage,
  safeFetch,
  validateFetchUrl,
  WebSearch
} from "./web-search.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import { opClass, resolveDeadline } from "../../utils/learned-deadline.js";
import { failOpenBounds } from "../../utils/deadline.js";
import { fetchSearchBody } from "./web-search-backends.js";
import { ADMIT_EVERY_HOP } from "../../utils/tool-call-context.js";

function redirectTo(location: string): Response {
  return new Response(null, { status: 302, headers: { location } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("safeFetch", () => {
  it("blocks a redirect to the cloud metadata endpoint", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(redirectTo("http://169.254.169.254/latest/meta-data/"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(safeFetch("https://evil.example.com/start", {}, ADMIT_EVERY_HOP)).rejects.toThrow(
      /Redirect to 'http:\/\/169\.254\.169\.254/
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("blocks a redirect to a private RFC 1918 address", async () => {
    const fetchMock = vi.fn().mockResolvedValue(redirectTo("http://10.0.0.5/internal-admin"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(safeFetch("https://evil.example.com/start", {}, ADMIT_EVERY_HOP)).rejects.toThrow(
      /private IP/i
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("blocks a redirect to localhost", async () => {
    const fetchMock = vi.fn().mockResolvedValue(redirectTo("http://localhost:8080/"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(safeFetch("https://evil.example.com/start", {}, ADMIT_EVERY_HOP)).rejects.toThrow(
      /localhost/i
    );
  });

  it("blocks a redirect to a non-http scheme", async () => {
    const fetchMock = vi.fn().mockResolvedValue(redirectTo("file:///etc/passwd"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(safeFetch("https://evil.example.com/start", {}, ADMIT_EVERY_HOP)).rejects.toThrow(
      /not allowed/i
    );
  });

  it("rejects a blocked initial URL without making any request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      safeFetch("http://169.254.169.254/latest/meta-data/", {}, ADMIT_EVERY_HOP)
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("follows a safe redirect with redirect: manual on every hop", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectTo("https://good.example.com/final"))
      .mockResolvedValueOnce(new Response("hello", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const { response } = await safeFetch("https://start.example.com/begin", {}, ADMIT_EVERY_HOP);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("hello");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://start.example.com/begin",
      expect.objectContaining({ redirect: "manual" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://good.example.com/final",
      expect.objectContaining({ redirect: "manual" })
    );
  });

  it("resolves relative redirect locations against the current URL", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectTo("/moved"))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await safeFetch("https://start.example.com/begin", {}, ADMIT_EVERY_HOP);

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://start.example.com/moved",
      expect.objectContaining({ redirect: "manual" })
    );
  });

  it("gives up after MAX_REDIRECT_HOPS redirects", async () => {
    const fetchMock = vi.fn().mockResolvedValue(redirectTo("https://loop.example.com/again"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(safeFetch("https://loop.example.com/start", {}, ADMIT_EVERY_HOP)).rejects.toThrow(
      /Too many redirects/
    );
    expect(fetchMock).toHaveBeenCalledTimes(MAX_REDIRECT_HOPS + 1);
  });

  it("returns a 3xx response without a Location header as-is", async () => {
    // Fresh Response per call — a Response body is single-use.
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response(null, { status: 304 }));
    vi.stubGlobal("fetch", fetchMock);

    const { response } = await safeFetch("https://start.example.com/cached", {}, ADMIT_EVERY_HOP);
    expect(response.status).toBe(304);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("WebSearch.fetchUrl", () => {
  it("returns an error instead of following a redirect to a private IP", async () => {
    const fetchMock = vi.fn().mockResolvedValue(redirectTo("http://192.168.1.1/router-admin"));
    vi.stubGlobal("fetch", fetchMock);

    const workspaceRoot = makeTempDirSync("mokun-websearch-");
    const webSearch = new WebSearch({ workspaceRoot });

    const result = await webSearch.fetchUrl("https://evil.example.com/start");

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/private IP/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("follows a safe redirect and records the final URL", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectTo("/en/intro"))
      .mockResolvedValueOnce(new Response("# Intro page", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const workspaceRoot = makeTempDirSync("mokun-websearch-");
    const webSearch = new WebSearch({ workspaceRoot });

    const result = await webSearch.fetchUrl("https://docs.example.com/auto-mode");

    expect(result.success).toBe(true);
    expect(result.redirected).toBe(true);
    expect(result.requestedUrl).toBe("https://docs.example.com/auto-mode");
    expect(result.finalUrl).toBe("https://docs.example.com/en/intro");
    expect(result.content).toContain("Intro page");
  });
});

describe("WebSearch.search performance controls", () => {
  function duckHtml(count: number): string {
    return Array.from(
      { length: count },
      (_, index) => `
        <div class="result">
          <a rel="nofollow" class="result__a" href="https://example.com/${index + 1}">Result ${index + 1}</a>
          <a class="result__snippet">Snippet ${index + 1}</a>
        </div>
      `
    ).join("\n");
  }

  it("honors per-call maxResults and keeps result caps out of shared cache entries", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => new Response(duckHtml(6), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const workspaceRoot = makeTempDirSync("mokun-websearch-");
    const webSearch = new WebSearch({ workspaceRoot, backend: "duckduckgo" });

    const two = await webSearch.search("cache scoped query", { maxResults: 2 });
    const four = await webSearch.search("cache scoped query", { maxResults: 4 });

    expect(two.results).toHaveLength(2);
    expect(four.results).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the results when a source class matches none of them", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => new Response(duckHtml(3), { status: 200 }))
    );
    const webSearch = new WebSearch({
      workspaceRoot: makeTempDirSync("mokun-websearch-"),
      backend: "duckduckgo"
    });

    const result = await webSearch.search("laptop battery comparison", { sourceKind: "news" });

    expect(result.success).toBe(true);
    expect(result.results).toHaveLength(3);
  });

  it("deduplicates concurrent identical searches while the backend request is in flight", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async () =>
          new Promise<Response>((resolve) =>
            setTimeout(() => resolve(new Response(duckHtml(3), { status: 200 })), 20)
          )
      );
    vi.stubGlobal("fetch", fetchMock);
    const workspaceRoot = makeTempDirSync("mokun-websearch-");
    const webSearch = new WebSearch({ workspaceRoot, backend: "duckduckgo" });

    const [first, second] = await Promise.all([
      webSearch.search("same query", { maxResults: 3 }),
      webSearch.search("same query", { maxResults: 3 })
    ]);

    expect(first.results).toHaveLength(3);
    expect(second.results).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("validateFetchUrl", () => {
  it("rejects loopback, link-local, private, and metadata hosts", () => {
    for (const url of [
      "http://localhost/x",
      "http://127.0.0.1/x",
      "http://[::1]/x",
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://10.1.2.3/x",
      "http://172.16.0.1/x",
      "http://192.168.0.1/x",
      "file:///etc/passwd",
      "ftp://example.com/x"
    ]) {
      expect(validateFetchUrl(url).ok, url).toBe(false);
    }
  });

  it("allows ordinary public http(s) URLs", () => {
    expect(validateFetchUrl("https://example.com/page").ok).toBe(true);
    expect(validateFetchUrl("http://93.184.216.34/page").ok).toBe(true);
  });
});

describe("filterByDomains", () => {
  const results = [
    { title: "a", url: "https://docs.python.org/3/", snippet: "", source: "web" as const },
    { title: "b", url: "https://blog.example.com/post", snippet: "", source: "web" as const },
    { title: "c", url: "https://example.com/page", snippet: "", source: "web" as const }
  ];

  it("keeps only allowed domains, including subdomains", () => {
    const out = filterByDomains(results, { allowedDomains: ["example.com"] });
    expect(out.map((r) => r.title)).toEqual(["b", "c"]);
  });

  it("drops blocked domains", () => {
    const out = filterByDomains(results, { blockedDomains: ["python.org"] });
    expect(out.map((r) => r.title)).toEqual(["b", "c"]);
  });

  it("applies allow before block", () => {
    const out = filterByDomains(results, {
      allowedDomains: ["example.com"],
      blockedDomains: ["blog.example.com"]
    });
    expect(out.map((r) => r.title)).toEqual(["c"]);
  });

  it("does not let a domain match mid-hostname", () => {
    const tricky = [
      { title: "x", url: "https://example.com.evil.net/", snippet: "", source: "web" as const }
    ];
    expect(filterByDomains(tricky, { allowedDomains: ["example.com"] })).toEqual([]);
  });
});

describe("filterByRecency", () => {
  it("drops dated results older than the window and keeps undated ones", () => {
    const old = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
    const fresh = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const results = [
      {
        title: "old",
        url: "https://a.example",
        snippet: "",
        source: "web" as const,
        publishedAt: old
      },
      {
        title: "fresh",
        url: "https://b.example",
        snippet: "",
        source: "web" as const,
        publishedAt: fresh
      },
      { title: "undated", url: "https://c.example", snippet: "", source: "web" as const },
      {
        title: "unparseable",
        url: "https://d.example",
        snippet: "",
        source: "web" as const,
        publishedAt: "2 fortnights ago"
      }
    ];
    const out = filterByRecency(results, "week");
    expect(out.map((r) => r.title)).toEqual(["fresh", "undated", "unparseable"]);
  });
});

describe("parseExaResults", () => {
  it("parses a results-wrapper payload into individual entries", () => {
    const payload = JSON.stringify({
      results: [
        {
          title: "Doc page",
          url: "https://docs.example.com/x",
          publishedDate: "2026-05-01T00:00:00.000Z",
          text: "Body text"
        },
        { title: "No URL entry", text: "skipped" },
        { url: "https://untitled.example.com/y", highlights: ["h1", "h2"] }
      ]
    });
    const out = parseExaResults(payload, 10);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      title: "Doc page",
      url: "https://docs.example.com/x",
      snippet: "Body text",
      publishedAt: "2026-05-01T00:00:00.000Z"
    });
    expect(out[1]).toMatchObject({
      title: "https://untitled.example.com/y",
      snippet: "h1 … h2"
    });
  });

  it("parses a bare-array payload and respects maxResults", () => {
    const payload = JSON.stringify([
      { title: "1", url: "https://a.example", text: "x" },
      { title: "2", url: "https://b.example", text: "y" }
    ]);
    expect(parseExaResults(payload, 1)).toHaveLength(1);
  });

  it("returns empty for non-JSON content so the caller can fall back", () => {
    expect(parseExaResults("Title: something\nURL: somewhere", 10)).toEqual([]);
  });
});

describe("looksLikeJsShell", () => {
  it("flags large HTML that converts to almost nothing", () => {
    expect(looksLikeJsShell("x".repeat(30_000), "Loading…")).toBe(true);
  });

  it("does not flag small pages or content-rich conversions", () => {
    expect(looksLikeJsShell("x".repeat(5_000), "tiny")).toBe(false);
    expect(looksLikeJsShell("x".repeat(30_000), "m".repeat(2_000))).toBe(false);
  });
});

describe("thin markdown HTML skeleton", () => {
  it("flags small static pages whose markdown collapsed", () => {
    expect(looksLikeThinMarkdown("x".repeat(2_000), "Home")).toBe(true);
    expect(looksLikeThinMarkdown("x".repeat(2_000), "m".repeat(800))).toBe(false);
    expect(looksLikeThinMarkdown("tiny", "Home")).toBe(false);
  });

  it("extracts links and images from source HTML", () => {
    const skeleton = formatHtmlSkeleton(
      `<nav><a href="/leistungen">Leistungen</a></nav><img src="/logo.png" alt="Logo">`
    );
    expect(skeleton).toContain("Leistungen → /leistungen");
    expect(skeleton).toContain("Logo → /logo.png");
  });

  it("cuts link text and the whole skeleton by token cost without splitting a grapheme", () => {
    const family = "👨\u200D👩\u200D👧\u200D👦";
    const skeleton = formatHtmlSkeleton(
      `<a href="/ja">${"料金表".repeat(60)}</a><a href="/emoji">${family.repeat(30)}</a>`
    );
    const [japanese, emoji] = skeleton.split("\n").filter((line) => line.includes(" → /"));
    // 80 Latin equivalents at three per glyph: 26 glyphs, not 80 characters.
    expect(japanese).toBe(`- ${"料金表".repeat(8)}料金 → /ja`);
    // 7 equivalents per sequence: 11 whole sequences fit in 80.
    expect(emoji).toBe(`- ${family.repeat(11)} → /emoji`);

    const many = Array.from({ length: 40 }, (_, i) => `<a href="/p${i}">${"概要".repeat(40)}</a>`);
    const capped = formatHtmlSkeleton(many.join(""));
    expect(latinEquivalentLength(capped)).toBeLessThanOrEqual(3_500);
    expect(capped).not.toMatch(/[\uD800-\uDBFF]$/);
  });
});

describe("search recency parameters", () => {
  it("passes df to DuckDuckGo when recency is set", async () => {
    // Fresh Response per call — the backend failover chain fetches more than once.
    const fetchMock = vi.fn(
      async (..._args: unknown[]) => new Response("<html></html>", { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const workspaceRoot = makeTempDirSync("mokun-ws-");
    const ws = new WebSearch({ workspaceRoot, backend: "duckduckgo" });

    await ws.search("python release notes", { recency: "week" });

    const calledUrl = String(fetchMock.mock.calls[0]?.[0] ?? "");
    expect(calledUrl).toContain("html.duckduckgo.com");
    expect(calledUrl).toContain("df=w");
  });

  it("reports a search no backend could answer as a failure, not as zero hits", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      })
    );
    const ws = new WebSearch({
      workspaceRoot: makeTempDirSync("mokun-ws-"),
      backend: "duckduckgo"
    });

    const offline = await ws.search("offline probe query");
    expect(offline.success).toBe(false);
    expect(offline.error).toContain("no search backend answered");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html></html>", { status: 200 }))
    );
    const empty = await ws.search("answered with nothing query");
    expect(empty).toMatchObject({ success: true, results: [], totalResults: 0 });
  });

  it("uses distinct cache slots for different filter options", async () => {
    // Return a real result — an empty page would (correctly) trigger the
    // backend failover chain and double the fetch count.
    const resultHtml = `<div class="result"><a rel="nofollow" class="result__a" href="https://example.com/1">R1</a><a class="result__snippet">S1</a></div>`;
    // Fresh Response per call — a Response body is single-use, and a consumed
    // body would make the second search fail over to the next backend.
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => new Response(resultHtml, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const workspaceRoot = makeTempDirSync("mokun-ws-");
    const ws = new WebSearch({ workspaceRoot, backend: "duckduckgo" });

    await ws.search("same query", { recency: "day" });
    await ws.search("same query", { recency: "year" });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("uses distinct cache slots for different result pages", async () => {
    const resultHtml = `<div class="result"><a rel="nofollow" class="result__a" href="https://example.com/1">R1</a><a class="result__snippet">S1</a></div>`;
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => new Response(resultHtml, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const workspaceRoot = makeTempDirSync("mokun-ws-");
    const ws = new WebSearch({ workspaceRoot, backend: "duckduckgo" });

    await ws.search("same query", { page: 1 });
    await ws.search("same query", { page: 2 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondUrl = String(fetchMock.mock.calls[1]?.[0] ?? "");
    expect(secondUrl).toContain("s=");
  });
});

describe("decodeDuckDuckGoUrl", () => {
  it("unwraps the uddg redirect to the destination URL", () => {
    const wrapped =
      "//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.typescriptlang.org%2Fdocs%2Fnotes.html&amp;rut=abc123";
    expect(decodeDuckDuckGoUrl(wrapped)).toBe("https://www.typescriptlang.org/docs/notes.html");
  });

  it("upgrades protocol-relative URLs and passes plain URLs through", () => {
    expect(decodeDuckDuckGoUrl("//example.com/page")).toBe("https://example.com/page");
    expect(decodeDuckDuckGoUrl("https://example.com/page")).toBe("https://example.com/page");
  });
});

describe("backend failover chain", () => {
  const resultHtml = `<div class="result"><a rel="nofollow" class="result__a" href="https://example.com/ddg">DDG Result</a><a class="result__snippet">S</a></div>`;

  it("falls back to DuckDuckGo when the primary (Exa) backend returns nothing", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: unknown) => {
      const u = String(url);
      if (u.includes("mcp.exa.ai")) return new Response("", { status: 500 });
      return new Response(resultHtml, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const workspaceRoot = makeTempDirSync("mokun-ws-");
    const ws = new WebSearch({ workspaceRoot });

    const result = await ws.search("failover query");
    expect(result.success).toBe(true);
    expect(result.results?.[0]?.url).toBe("https://example.com/ddg");
  });

  it("serves the expired cache entry when every backend fails", async () => {
    const workspaceRoot = makeTempDirSync("mokun-ws-");
    // Seed the cache with a successful DDG search, TTL effectively zero.
    const okFetch = vi
      .fn()
      .mockImplementation(async () => new Response(resultHtml, { status: 200 }));
    vi.stubGlobal("fetch", okFetch);
    const seed = new WebSearch({ workspaceRoot, backend: "duckduckgo", cacheTtlHours: 0 });
    const seeded = await seed.search("offline query");
    expect(seeded.results).toHaveLength(1);

    // All backends dead now — the stale entry must still be served.
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const ws = new WebSearch({ workspaceRoot, backend: "duckduckgo", cacheTtlHours: 0 });
    const result = await ws.search("offline query");
    expect(result.success).toBe(true);
    expect(result.results).toHaveLength(1);
    expect(result.results?.[0]?.source).toBe("cache");
  });
});

describe("donsetchSearch chain integration", () => {
  const resultHtml = `<div class="result"><a rel="nofollow" class="result__a" href="https://example.com/ddg">DDG Result</a><a class="result__snippet">S</a></div>`;
  const runDonsetchSearchMock = vi.fn();

  afterEach(() => {
    runDonsetchSearchMock.mockReset();
    vi.unstubAllGlobals();
  });

  async function freshSearch(options: Record<string, unknown>) {
    vi.resetModules();
    vi.doMock("../definitions/handlers/web-donsetch-search.js", () => ({
      runDonsetchSearch: runDonsetchSearchMock
    }));
    const mod = (await import("./web-search.js")) as {
      WebSearch: typeof import("./web-search.js").WebSearch;
    };
    const workspaceRoot = makeTempDirSync("mokun-ws-");
    return new mod.WebSearch({ workspaceRoot, backend: "duckduckgo", ...options });
  }

  it("runs donsetch first when opted in and serves its results", async () => {
    runDonsetchSearchMock.mockResolvedValue([
      { title: "Consensus hit", url: "https://example.com/donsetch", snippet: "s", source: "web" }
    ]);
    const ws = await freshSearch({ donsetchSearch: true });

    const result = await ws.search("consensus query");
    expect(runDonsetchSearchMock).toHaveBeenCalled();
    expect(result.success).toBe(true);
    expect(result.results?.[0]?.url).toBe("https://example.com/donsetch");
  });

  it("falls through to the standard chain when donsetch returns nothing", async () => {
    runDonsetchSearchMock.mockResolvedValue(null);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => new Response(resultHtml, { status: 200 }))
    );
    const ws = await freshSearch({ donsetchSearch: true });

    const result = await ws.search("fallback query");
    expect(result.success).toBe(true);
    expect(result.results?.[0]?.url).toBe("https://example.com/ddg");
  });

  it("does not call donsetch when the option is off", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => new Response(resultHtml, { status: 200 }))
    );
    const ws = await freshSearch({});

    const result = await ws.search("plain query");
    expect(runDonsetchSearchMock).not.toHaveBeenCalled();
    expect(result.results?.[0]?.url).toBe("https://example.com/ddg");
  });
});

describe("image search", () => {
  it("returns direct image URLs from DuckDuckGo images", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: unknown) => {
      const u = String(url);
      if (u.includes("duckduckgo.com/i.js")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                title: "Toco toucan",
                image: "https://img.example.com/toucan.jpg",
                thumbnail: "https://img.example.com/toucan-thumb.jpg",
                url: "https://example.com/toucan-page",
                width: 1200,
                height: 800
              },
              { title: "http only", image: "http://insecure.example.com/x.jpg" }
            ]
          }),
          { status: 200 }
        );
      }
      // vqd token page
      return new Response('<script>vqd="123-456";</script>', { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const workspaceRoot = makeTempDirSync("mokun-ws-");
    const ws = new WebSearch({ workspaceRoot });

    const result = await ws.search("toucan photos", { kind: "images" });
    expect(result.success).toBe(true);
    expect(result.results).toHaveLength(1);
    expect(result.results?.[0]?.imageUrl).toBe("https://img.example.com/toucan.jpg");
    expect(result.results?.[0]?.thumbnailUrl).toBe("https://img.example.com/toucan-thumb.jpg");
    expect(result.results?.[0]?.url).toBe("https://example.com/toucan-page");
  });

  it("keeps image and web searches in separate cache slots", async () => {
    const resultHtml = `<div class="result"><a rel="nofollow" class="result__a" href="https://example.com/web">W</a><a class="result__snippet">S</a></div>`;
    const fetchMock = vi.fn().mockImplementation(async (url: unknown) => {
      const u = String(url);
      if (u.includes("duckduckgo.com/i.js")) {
        return new Response(
          JSON.stringify({
            results: [{ title: "img", image: "https://img.example.com/a.jpg" }]
          }),
          { status: 200 }
        );
      }
      if (u.includes("iax=images")) {
        return new Response('vqd="777-888"', { status: 200 });
      }
      return new Response(resultHtml, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const workspaceRoot = makeTempDirSync("mokun-ws-");
    const ws = new WebSearch({ workspaceRoot, backend: "duckduckgo" });

    const web = await ws.search("toucan", {});
    const images = await ws.search("toucan", { kind: "images" });
    expect(web.results?.[0]?.imageUrl).toBeUndefined();
    expect(images.results?.[0]?.imageUrl).toBe("https://img.example.com/a.jpg");
  });
});

describe("parseExaResults text format", () => {
  it("parses the current plain-text Title/URL/Published blocks", () => {
    const payload = [
      "Title: Toucans - BirdLife International",
      "URL: https://www.birdlife.org/birds/toucans/",
      "Published: 2021-06-20T10:58:24.000Z",
      "Author: N/A",
      "Highlights:",
      "Toucans are among the most recognisable birds. Life span: Up to 20 years",
      "",
      "---",
      "",
      "Title: How Long Do Toucans Live?",
      "URL: https://www.birdfact.com/articles/how-long-do-toucans-live",
      "Published: N/A",
      "Highlights:",
      "Detailed studies on toucan longevity are lacking."
    ].join("\n");

    const results = parseExaResults(payload, 5);
    expect(results).toHaveLength(2);
    expect(results[0]?.url).toBe("https://www.birdlife.org/birds/toucans/");
    expect(results[0]?.publishedAt).toContain("2021-06-20");
    expect(results[0]?.snippet).toContain("recognisable birds");
    expect(results[1]?.publishedAt).toBeUndefined();
  });

  it("returns empty for unparseable content instead of fabricating a blob", () => {
    expect(parseExaResults("just some prose without structure", 5)).toEqual([]);
  });
});

describe("resolveSearchPage", () => {
  it("clamps to a 1-based page in 1..20", () => {
    expect(resolveSearchPage(undefined)).toBe(1);
    expect(resolveSearchPage(0)).toBe(1);
    expect(resolveSearchPage(2.9)).toBe(2);
    expect(resolveSearchPage(99)).toBe(20);
  });
});

describe("fetchSearchBody", () => {
  const bounds = failOpenBounds(15_000);

  it("reads a 2xx body under a signal and answers undefined for other statuses", async () => {
    const signals: Array<AbortSignal | null | undefined> = [];
    const statuses = [200, 503];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      signals.push(init?.signal);
      return new Response("hits", { status: statuses.shift() ?? 500 });
    });
    const read = (response: Response) => response.text();
    await expect(fetchSearchBody("test-ok", "https://search.example/q", {}, read)).resolves.toBe(
      "hits"
    );
    await expect(
      fetchSearchBody("test-ok", "https://search.example/q", {}, read)
    ).resolves.toBeUndefined();
    expect(signals.every((signal) => signal instanceof AbortSignal)).toBe(true);
  });

  it("backs the backend's next deadline off after a timer cut", async () => {
    vi.stubGlobal("fetch", async () => {
      throw Object.assign(new Error("The operation timed out"), { name: "TimeoutError" });
    });
    await expect(
      fetchSearchBody("test-cut", "https://search.example/q", {}, (r) => r.text())
    ).rejects.toThrow("timed out");
    expect(resolveDeadline(opClass("web-search", "test-cut"), bounds)).toMatchObject({
      ms: 30_000,
      backoff: 1
    });
  });
});
