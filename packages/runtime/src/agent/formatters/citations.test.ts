import { describe, expect, it } from "vitest";

import { extractWebCitations, withDeclaredSources } from "./citations.js";
import { formatToon } from "./toon-formatters.js";

describe("extractWebCitations — web_search", () => {
  const results = [
    {
      title: "Announcing TypeScript 5.9",
      url: "https://devblogs.microsoft.com/typescript/announcing-typescript-5-9/",
      snippet: "Today we are excited…",
      source: "web",
      publishedAt: "2026-05-01"
    },
    {
      title: "Release Notes, Part 2",
      url: "https://www.typescriptlang.org/docs/notes.html",
      snippet: "What's new",
      source: "web",
      publishedAt: ""
    }
  ];

  it("parses JSON-serialized results", () => {
    const citations = extractWebCitations("web_search", JSON.stringify(results));
    expect(citations).toHaveLength(2);
    expect(citations[0]).toEqual({
      url: "https://devblogs.microsoft.com/typescript/announcing-typescript-5-9/",
      title: "Announcing TypeScript 5.9",
      publishedAt: "2026-05-01",
      snippet: "Today we are excited…"
    });
    expect(citations[1]).not.toHaveProperty("publishedAt");
    expect(citations[1]?.snippet).toBe("What's new");
  });

  it("parses TOON-table-serialized results, including quoted cells", () => {
    const toonResults = [
      { title: "Hello, comma world", url: "https://a.example/x", snippet: "s", source: "web" },
      { title: "Plain", url: "https://b.example/y", snippet: "s2", source: "web" }
    ];
    const citations = extractWebCitations("web_search", formatToon(toonResults));
    expect(citations).toEqual([
      { url: "https://a.example/x", title: "Hello, comma world", snippet: "s" },
      { url: "https://b.example/y", title: "Plain", snippet: "s2" }
    ]);
  });

  it("parses multi-query fanout sections and dedupes across them", () => {
    const sectionA = `=== Results for query 1: "a" ===\n${JSON.stringify(results)}`;
    const sectionB = `=== Results for query 2: "b" ===\n${JSON.stringify([results[0]])}`;
    const citations = extractWebCitations("web_search", `${sectionA}\n\n${sectionB}`);
    expect(citations).toHaveLength(2);
  });

  it("decodes HTML entities in the title and snippet shown to people", () => {
    const payload = JSON.stringify([
      {
        title: "Laptop 13&quot; ab &#8364; 1.179 &amp; mehr",
        url: "https://shop.example/a",
        snippet: "Kids&#39; sizes &lt;new&gt; &#x20AC;5 &unknown;",
        source: "web"
      }
    ]);
    const [citation] = extractWebCitations("web_search", payload);
    expect(citation?.title).toBe('Laptop 13" ab € 1.179 & mehr');
    expect(citation?.snippet).toBe("Kids' sizes <new> €5 &unknown;");
  });

  it("returns empty for error payloads and garbage", () => {
    expect(extractWebCitations("web_search", '{"success":false,"error":"nope"}')).toEqual([]);
    expect(extractWebCitations("web_search", "Error: search failed")).toEqual([]);
  });
});

describe("extractWebCitations — web_fetch", () => {
  it("uses the requested URL and the page heading as title", () => {
    const citations = extractWebCitations(
      "web_fetch",
      "# Example Domain\n\nThis domain is for documentation.",
      { url: "https://example.com" }
    );
    expect(citations).toEqual([
      {
        url: "https://example.com",
        title: "Example Domain",
        snippet: "This domain is for documentation."
      }
    ]);
  });

  it("maps batch fetches to per-section titles", () => {
    const output =
      "=== https://a.example ===\n# Page A\nbody\n\n=== https://b.example ===\nno heading here";
    const citations = extractWebCitations("web_fetch", output, {
      urls: ["https://a.example", "https://b.example"]
    });
    expect(citations).toEqual([
      { url: "https://a.example", title: "Page A", snippet: "body" },
      { url: "https://b.example", snippet: "no heading here" }
    ]);
  });

  it("normalizes serialized URL arrays from local model tool args", () => {
    const output =
      "=== https://a.example ===\n# Page A\nbody\n\n=== https://b.example ===\n# Page B\nbody";
    const citations = extractWebCitations("web_fetch", output, {
      url: '["https://a.example","https://b.example"]'
    });
    expect(citations).toEqual([
      { url: "https://a.example", title: "Page A", snippet: "body" },
      { url: "https://b.example", title: "Page B", snippet: "body" }
    ]);
  });

  it("ignores non-http args", () => {
    expect(extractWebCitations("web_fetch", "x", { url: "file:///etc/passwd" })).toEqual([]);
  });
});

describe("extractWebCitations — git pr_review", () => {
  it("extracts PR url and snippet from structured output", () => {
    const output = JSON.stringify({
      success: true,
      url: "https://github.com/org/repo/pull/42",
      title: "Add git workflow",
      comments: [{ author: "reviewer", body: "Please add tests for push safety.", kind: "review" }]
    });
    const citations = extractWebCitations("git", output, { action: "pr_review" });
    expect(citations).toHaveLength(1);
    expect(citations[0]?.url).toBe("https://github.com/org/repo/pull/42");
    expect(citations[0]?.snippet).toMatch(/push safety/);
  });
});

describe("extractWebCitations — other tools", () => {
  it("returns empty for non-web tools", () => {
    expect(extractWebCitations("shell_exec", "https://example.com in output")).toEqual([]);
    expect(extractWebCitations(undefined, "anything")).toEqual([]);
  });
});

describe("deep_research citations", () => {
  it("extracts the [Sn] source lines as citations", () => {
    const output = [
      "Deep research complete: 2 round(s), 3 sources read.",
      "",
      "Sources:",
      "[S1] Toucan | San Diego Zoo — https://animals.sandiegozoo.org/animals/toucan",
      "[S2] Toucan Fact Sheet | PBS — https://www.pbs.org/wnet/nature/blog/toucan-fact-sheet/",
      "",
      "Key findings per source (trimmed to a fair share each):",
      "irrelevant body text with a url https://example.com/not-a-source"
    ].join("\n");

    const citations = extractWebCitations("deep_research", output);
    expect(citations).toHaveLength(2);
    expect(citations[0]?.url).toBe("https://animals.sandiegozoo.org/animals/toucan");
    expect(citations[0]?.title).toBe("Toucan | San Diego Zoo");
    expect(citations[1]?.url).toContain("pbs.org");
  });
});

describe("extractWebCitations — MCP text results", () => {
  const search = [
    "**Kraftwerk**",
    "Kraftwerk is a German band formed in Düsseldorf.",
    "Article link: https://wiki.example/?curid=16797",
    "",
    "**Can (band)**",
    "Can were a German experimental group.",
    "Article link: https://wiki.example/?curid=2222",
    "",
    "# Neu!",
    "https://wiki.example/?curid=3333"
  ].join("\n");

  it("cites each item's source line, titled by its heading or bold line", () => {
    expect(extractWebCitations("mcp_wiki_search", search)).toEqual([
      { url: "https://wiki.example/?curid=16797", title: "Kraftwerk" },
      { url: "https://wiki.example/?curid=2222", title: "Can (band)" },
      { url: "https://wiki.example/?curid=3333", title: "Neu!" }
    ]);
  });

  it("takes a whole-line markdown link's text as the title", () => {
    expect(
      extractWebCitations("mcp_wiki_search", "- [Harmonia](https://wiki.example/harmonia)")
    ).toEqual([{ url: "https://wiki.example/harmonia", title: "Harmonia" }]);
  });

  it("ignores links inside running prose", () => {
    const body =
      "# Krautrock\nThe genre (see [Can](https://wiki.example/can) and https://wiki.example/neu for more) grew.";
    expect(extractWebCitations("mcp_wiki_readArticle", body)).toEqual([]);
  });

  it("does not read an article's link sections as its sources", () => {
    const paragraph =
      "Die Gruppe Wellenkamm entstand in einem Kellerstudio und spielte zunächst lange Improvisationen mit Orgel und Bandmaschinen. ";
    const article = [
      "# Wellenkamm",
      paragraph.repeat(160),
      "## Weblinks",
      "- [Offizielle Website](https://wellenkamm.example/)",
      "- [Diskografie](https://archiv.example/wellenkamm)",
      "## Normdaten",
      "[GND](https://normdaten.example/gnd/123)",
      "[VIAF](https://normdaten.example/viaf/456)"
    ].join("\n");
    expect(extractWebCitations("mcp_wiki_readArticle", article)).toEqual([]);
  });

  it("dedupes by URL and caps the list", () => {
    const many = Array.from(
      { length: 30 },
      (_, i) => `**Item ${i}**\nsource: https://x.example/${i}`
    );
    expect(extractWebCitations("mcp_wiki_search", many.join("\n"))).toHaveLength(12);
    expect(
      extractWebCitations(
        "mcp_wiki_search",
        "**A**\nhttps://x.example/a\n**A**\nhttps://x.example/a"
      )
    ).toHaveLength(1);
  });

  it("yields nothing for a non-MCP unknown tool", () => {
    expect(extractWebCitations("custom_tool", search)).toEqual([]);
  });
});

describe("deep_research source lines in adversarial text", () => {
  it("reads sources around a 100 KB white-space run and rejects it as a title", () => {
    const hostile = `[S0]\ta${"\t".repeat(100_000)}— `;
    const output = [
      hostile,
      "[S1] Title \u2014 https://example.com/a",
      "[S2]   \u2014 https://example.com/b"
    ].join("\n");
    const citations = extractWebCitations("deep_research", output);
    expect(citations.map((c) => c.url)).toEqual(["https://example.com/a", "https://example.com/b"]);
    expect(citations[0]?.title).toBe("Title");
    expect(citations[1]?.title).toBeUndefined();
  });

  it("splits source lines at any line terminator and needs a host after the scheme", () => {
    const output =
      "[S1] A \u2014 https://a.example\r[S2] B \u2014 https://b.example\u2028[S3] C \u2014 https://";
    expect(extractWebCitations("deep_research", output).map((c) => c.url)).toEqual([
      "https://a.example",
      "https://b.example"
    ]);
  });
});

describe("withDeclaredSources", () => {
  it("adds a declared page's icon to the citation of the same URL instead of repeating it", () => {
    const found = [
      { url: "https://wiki.example.org/a", title: "Page A" },
      { url: "https://other.example.com/b", title: "Page B" }
    ];
    const merged = withDeclaredSources(found, [
      { url: "https://wiki.example.org/a", favicon: "data:image/png;base64,AAAA" },
      { url: "file:///tmp/notes.md", title: "notes.md" }
    ]);
    expect(merged).toEqual([
      { url: "https://wiki.example.org/a", title: "Page A", favicon: "data:image/png;base64,AAAA" },
      { url: "https://other.example.com/b", title: "Page B" },
      { url: "file:///tmp/notes.md", title: "notes.md" }
    ]);
  });
});
