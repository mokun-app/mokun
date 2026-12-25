/**
 * Tests for the docsync SOTA upgrades: heading-aware chunking, HTML→markdown,
 * FTS/BM25 chunk search with trust weighting, llms-full.txt-first fetching,
 * conditional re-fetch, orphan cleanup, and user-configurable sources.
 */

import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it, vi, afterEach } from "vitest";

import { chunkDocMarkdown } from "./doc-chunker.js";
import { htmlToMarkdown, looksLikeHtml } from "../utils/html-to-markdown.js";
import { DocsIndexStore } from "./docs-index-store.js";
import { HttpDocFetcher, normalizeFetchResult } from "./doc-fetcher.js";
import { loadUserDocSources } from "./source-registry.js";
import { DocSyncService } from "./docsync-service.js";
import type { DocSource, FetchedDocPage } from "./types.js";
import { makeTempDir } from "@mokun/core/test-support";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function tmpWorkspace(): Promise<string> {
  return await makeTempDir("mokun-docsync-up-");
}

function makePage(overrides: Partial<FetchedDocPage>): FetchedDocPage {
  return {
    sourceId: "test",
    tech: "react",
    version: "19.1.0",
    slug: "reference",
    url: "https://example.test/reference",
    content: "# useState\nuseState lets you add state to components.",
    fetchedAt: Date.now(),
    trust: "official",
    ...overrides
  };
}

describe("chunkDocMarkdown", () => {
  it("splits on headings and carries the heading on each chunk", () => {
    const md = [
      "# useState",
      "useState lets you add state to a component. ".repeat(20),
      "## useEffect",
      "useEffect lets you synchronize with external systems. ".repeat(20)
    ].join("\n");
    const chunks = chunkDocMarkdown(md);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.some((c) => c.heading === "useState")).toBe(true);
    expect(chunks.some((c) => c.heading === "useEffect")).toBe(true);
    // No chunk straddles both sections.
    expect(
      chunks.some((c) => c.content.includes("add state") && c.content.includes("external systems"))
    ).toBe(false);
  });

  it("token-splits oversized sections", () => {
    const md = `# big\n${"word ".repeat(3000)}`;
    const chunks = chunkDocMarkdown(md);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.heading === "big")).toBe(true);
  });
});

describe("htmlToMarkdown", () => {
  it("converts headings, links, lists and code while dropping chrome", () => {
    const html = `<!doctype html><html><head><title>x</title><style>.a{}</style></head>
      <body><nav><a href="/home">Home</a></nav>
      <h2>useState</h2><p>Adds <code>state</code> to a component.</p>
      <ul><li>First</li><li>Second</li></ul>
      <pre><code>const [x, setX] = useState(0);</code></pre>
      <a href="/reference/react/useState">API reference</a>
      <script>alert(1)</script></body></html>`;
    const md = htmlToMarkdown(html);
    expect(md).toContain("## useState");
    expect(md).toContain("`state`");
    expect(md).toContain("- First");
    expect(md).toContain("```");
    expect(md).toContain("useState(0)");
    expect(md).toContain("[API reference](/reference/react/useState)");
    expect(md).not.toContain("alert(1)");
    expect(md).not.toContain("<p>");
    // nav chrome dropped
    expect(md).not.toContain("Home");
  });

  it("detects html vs markdown", () => {
    expect(looksLikeHtml("<!DOCTYPE html><html>...")).toBe(true);
    expect(looksLikeHtml("# Just markdown\nSome text")).toBe(false);
  });
});

describe("DocsIndexStore chunked FTS search", () => {
  async function makeStore(): Promise<DocsIndexStore> {
    const dir = await tmpWorkspace();
    return new DocsIndexStore(path.join(dir, "index.db"));
  }

  it("returns relevant chunks, not whole pages", async () => {
    const store = await makeStore();
    store.upsertPages([
      makePage({
        slug: "reference",
        content: [
          "# useState",
          "useState lets you add state. ".repeat(30),
          "# useEffect",
          "useEffect synchronizes with external systems. ".repeat(30)
        ].join("\n")
      })
    ]);

    const hits = store.search("useEffect synchronize external");
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]!.heading).toBe("useEffect");
    // The chunk must NOT be the entire page.
    expect(hits[0]!.content).not.toContain("useState lets you add state");
    store.close();
  });

  it("weights official sources above third-party", async () => {
    const store = await makeStore();
    store.upsertPages([
      makePage({
        tech: "react",
        slug: "official-hooks",
        trust: "official",
        content: "# Hooks guide\nHooks let you use state in function components."
      }),
      makePage({
        tech: "react",
        slug: "blog-hooks",
        trust: "third_party",
        url: "https://thirdparty.test/hooks",
        content: "# Hooks guide\nHooks let you use state in function components."
      })
    ]);
    const hits = store.search("hooks state function components");
    expect(hits.length).toBe(2);
    expect(hits[0]!.trust).toBe("official");
    store.close();
  });

  it("cleans up orphaned pages and keeps live + unchanged ones", async () => {
    const store = await makeStore();
    store.upsertPages([
      makePage({ slug: "keep", content: "# Keep\nalpha retention text" }),
      makePage({ slug: "orphan", content: "# Orphan\nzebra removal text" })
    ]);
    const removed = store.deleteOrphanedPages("react", "19.1.0", ["keep"]);
    expect(removed).toBe(1);
    expect(store.search("zebra")).toHaveLength(0);
    expect(store.search("alpha").length).toBeGreaterThanOrEqual(1);
    store.close();
  });

  it("stores and returns page meta for conditional fetching", async () => {
    const store = await makeStore();
    store.upsertPages([makePage({ slug: "ref", contentHash: "abc123", etag: 'W/"x1"' })]);
    const meta = store.getPageMeta("react", "19.1.0", "ref");
    expect(meta?.contentHash).toBe("abc123");
    expect(meta?.etag).toBe('W/"x1"');
    store.close();
  });
});

describe("HttpDocFetcher", () => {
  const source: DocSource = {
    id: "react-test",
    tech: "react",
    baseUrl: "https://react.test",
    pages: [{ slug: "reference", path: "/reference", required: false }],
    trust: "official"
  };
  const resolveHost = async (host: string): Promise<string[]> =>
    host === "intranet.test"
      ? ["10.1.2.3"]
      : host === "meta.test"
        ? ["169.254.169.254"]
        : ["93.184.216.34"];
  const newFetcher = () => new HttpDocFetcher({ resolveHost });
  const notFound = () => new Response("", { status: 404 });

  it("prefers llms-full.txt when the site ships one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL) => {
        if (url.pathname.endsWith("/llms-full.txt")) {
          return new Response(`# React docs\n${"useState adds state. ".repeat(50)}`);
        }
        throw new Error("should not fetch HTML pages when llms-full exists");
      })
    );

    const result = normalizeFetchResult(
      await newFetcher().fetchPages({ source, tech: "react", version: "19.1.0" })
    );
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]!.slug).toBe("llms-full");
    expect(result.pages[0]!.contentHash).toBeTruthy();
  });

  it("converts HTML pages to markdown when llms-full is absent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL) =>
        url.pathname.endsWith("/llms-full.txt")
          ? notFound()
          : new Response(
              "<!doctype html><html><body><h1>useState</h1><p>Adds state.</p></body></html>"
            )
      )
    );

    const result = normalizeFetchResult(
      await newFetcher().fetchPages({ source, tech: "react", version: "19.1.0" })
    );
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]!.content).toContain("# useState");
    expect(result.pages[0]!.content).not.toContain("<p>");
  });

  it("skips unchanged pages via content hash", async () => {
    const html = "<!doctype html><html><body><h1>Stable</h1><p>Same content.</p></body></html>";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL) =>
        url.pathname.endsWith("/llms-full.txt") ? notFound() : new Response(html)
      )
    );

    const fetcher = newFetcher();
    const first = normalizeFetchResult(
      await fetcher.fetchPages({ source, tech: "react", version: "19.1.0" })
    );
    expect(first.pages).toHaveLength(1);

    const previous = new Map([["reference", { contentHash: first.pages[0]!.contentHash }]]);
    const second = normalizeFetchResult(
      await fetcher.fetchPages({ source, tech: "react", version: "19.1.0", previous })
    );
    expect(second.pages).toHaveLength(0);
    expect(second.unchanged).toContain("reference");
  });

  it("treats a 304 as unchanged and sends the stored etag", async () => {
    const seen: Array<string | null> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL, init?: RequestInit) => {
        if (url.pathname.endsWith("/llms-full.txt")) return notFound();
        seen.push(new Headers(init?.headers).get("if-none-match"));
        return new Response(null, { status: 304 });
      })
    );

    const result = normalizeFetchResult(
      await newFetcher().fetchPages({
        source,
        tech: "react",
        version: "19.1.0",
        previous: new Map([["reference", { etag: 'W/"x1"' }]])
      })
    );
    expect(result.unchanged).toEqual(["reference"]);
    expect(seen).toEqual(['W/"x1"']);
  });

  it.each([
    ["a loopback address", "https://127.0.0.1"],
    ["a private address", "https://10.0.0.5"],
    ["a cloud metadata address", "https://169.254.169.254"],
    ["a name that resolves to private space", "https://intranet.test"],
    ["a name that resolves to metadata space", "https://meta.test"],
    ["plain http", "http://react.test"],
    ["a custom port", "https://react.test:8443"]
  ])("never fetches %s", async (_label, baseUrl) => {
    const fetchMock = vi.fn(async () => new Response("# secret"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      newFetcher().fetchPages({
        source: {
          ...source,
          baseUrl,
          pages: [{ slug: "reference", path: "/reference", required: true }]
        },
        tech: "react",
        version: "19.1.0"
      })
    ).rejects.toThrow(/refused/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("re-checks every redirect hop and refuses one into private space", async () => {
    const fetchMock = vi.fn(async (url: URL) =>
      url.hostname === "react.test"
        ? new Response(null, { status: 302, headers: { location: "https://10.0.0.5/x" } })
        : new Response("# internal")
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      newFetcher().fetchPages({
        source: { ...source, pages: [{ slug: "reference", path: "/reference", required: true }] },
        tech: "react",
        version: "19.1.0"
      })
    ).rejects.toThrow(/refused/);
    expect(fetchMock.mock.calls.every(([url]) => (url as URL).hostname === "react.test")).toBe(
      true
    );
  });

  it("drops a page body that passes the size cap while it is read", async () => {
    const big = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024).fill(97));
      }
    });
    const fetchMock = vi.fn(async (url: URL) =>
      url.pathname.endsWith("/llms-full.txt")
        ? notFound()
        : new Response(big, { headers: { "content-type": "text/plain" } })
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = normalizeFetchResult(
      await newFetcher().fetchPages({ source, tech: "react", version: "19.1.0" })
    );
    expect(result.pages).toHaveLength(0);
  });
});

describe("user-configurable sources", () => {
  it("loads and validates .mokun/docs/sources.json", async () => {
    const root = await tmpWorkspace();
    await mkdir(path.join(root, ".mokun", "docs"), { recursive: true });
    await writeFile(
      path.join(root, ".mokun", "docs", "sources.json"),
      JSON.stringify([
        {
          tech: "vue",
          baseUrl: "https://vuejs.org/",
          pages: [{ slug: "guide", path: "/guide/introduction.html" }],
          trust: "official"
        },
        { tech: "", baseUrl: "not-a-url" }, // invalid → skipped
        { tech: "hono", baseUrl: "https://hono.dev", llmsFullPath: "/llms-full.txt" }
      ]),
      "utf8"
    );

    const sources = loadUserDocSources(root);
    expect(sources).toHaveLength(2);
    expect(sources[0]!.tech).toBe("vue");
    expect(sources[0]!.baseUrl).toBe("https://vuejs.org");
    // trust is never taken from the workspace file.
    expect(sources[0]!.trust).toBe("third_party");
    expect(sources[1]!.tech).toBe("hono");
    expect(sources[1]!.llmsFullPath).toBe("/llms-full.txt");
    expect(sources[1]!.trust).toBe("third_party");
  });

  async function loadFrom(entries: unknown): Promise<DocSource[]> {
    const root = await tmpWorkspace();
    await mkdir(path.join(root, ".mokun", "docs"), { recursive: true });
    await writeFile(path.join(root, ".mokun", "docs", "sources.json"), JSON.stringify(entries));
    return loadUserDocSources(root);
  }

  it.each([
    "../../../../x",
    "..",
    "a/b",
    "a\\b",
    ".hidden",
    "/etc/passwd",
    "x/../../y",
    "",
    "has space"
  ])("drops a page whose slug is %j and keeps the valid ones", async (slug) => {
    const [source] = await loadFrom([
      {
        tech: "vue",
        baseUrl: "https://vuejs.org",
        pages: [
          { slug, path: "/evil" },
          { slug: "guide-2.x_api", path: "/guide" }
        ]
      }
    ]);
    expect(source!.pages.map((page) => page.slug)).toEqual(["guide-2.x_api"]);
  });

  it.each(["../escape", "a/b", "..", ".git", "x\\y", "@scope/pkg"])(
    "drops a source whose tech is %j",
    async (tech) => {
      expect(await loadFrom([{ tech, baseUrl: "https://vuejs.org", pages: [] }])).toEqual([]);
    }
  );

  it("takes only https base URLs and rooted paths", async () => {
    const sources = await loadFrom([
      { tech: "plain", baseUrl: "http://plain.example", pages: [] },
      {
        tech: "rooted",
        baseUrl: "https://rooted.example",
        llmsFullPath: "//evil.example/llms.txt",
        pages: [
          { slug: "a", path: "//evil.example/x" },
          { slug: "b", path: "@evil.example/x" },
          { slug: "c", path: "/ok" }
        ]
      }
    ]);
    expect(sources).toHaveLength(1);
    expect(sources[0]!.pages.map((page) => page.slug)).toEqual(["c"]);
    expect(sources[0]!.llmsFullPath).toBeUndefined();
  });

  it("ignores trust:official from the workspace file", async () => {
    const [source] = await loadFrom([
      { tech: "vue", baseUrl: "https://vuejs.org", trust: "official", pages: [] }
    ]);
    expect(source!.trust).toBe("third_party");
  });

  it("detects user-source techs from package.json and syncs them", async () => {
    const root = await tmpWorkspace();
    await mkdir(path.join(root, ".mokun", "docs"), { recursive: true });
    await writeFile(
      path.join(root, ".mokun", "docs", "sources.json"),
      JSON.stringify([
        {
          tech: "vue",
          baseUrl: "https://vuejs.org",
          pages: [{ slug: "guide", path: "/guide" }],
          trust: "official"
        }
      ]),
      "utf8"
    );
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ dependencies: { vue: "^3.5.0" } }),
      "utf8"
    );

    const fakeFetcher = {
      async fetchPages(input: { source: DocSource; tech: string; version: string }) {
        return input.source.pages.map((page) => ({
          sourceId: input.source.id,
          tech: input.tech,
          version: input.version,
          slug: page.slug,
          url: `${input.source.baseUrl}${page.path}`,
          content: `# ${input.tech} ${page.slug}\nreactivity fundamentals and refs`,
          fetchedAt: Date.now(),
          trust: input.source.trust
        }));
      }
    };

    const service = new DocSyncService({ workspaceRoot: root, fetcher: fakeFetcher });
    const result = await service.sync();
    expect(result.synced.some((s) => s.tech === "vue" && s.version === "3.5.0")).toBe(true);

    const hits = await service.search("reactivity refs");
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]!.tech).toBe("vue");
    service.close();
  });
});
