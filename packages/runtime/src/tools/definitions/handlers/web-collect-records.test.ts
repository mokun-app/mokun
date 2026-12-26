import { mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveWorkspaceOutputPath } from "./web-collect-records.js";
import { handleWebCollect } from "./web-collect-handler.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
import {
  webFetchErrorPage,
  webFetchPageFromContent,
  type WebFetchPageResult
} from "../../web/web-fetch-result.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("resolveWorkspaceOutputPath", () => {
  it("resolves artifacts/ under the workspace root and reports the same path", async () => {
    const root = await makeTempDir("mokun-collect-root-");
    const resolved = resolveWorkspaceOutputPath(
      root,
      "artifacts/feeds/posts.jsonl",
      ".mokun/web-collections/default.jsonl"
    );
    expect(resolved.rel).toBe("artifacts/feeds/posts.jsonl");
    expect(resolved.abs).toBe(path.join(root, "artifacts/feeds/posts.jsonl"));
  });

  it("refuses an output path outside the workspace root", async () => {
    const root = await makeTempDir("mokun-collect-escape-");
    expect(() => resolveWorkspaceOutputPath(root, "/etc/passwd", "x.jsonl")).toThrow(/escapes/);
  });

  it("refuses an output below a directory linked out of the workspace", async () => {
    const base = await makeTempDir("mokun-collect-link-");
    const root = path.join(base, "project");
    const outside = path.join(base, "elsewhere");
    mkdirSync(root, { recursive: true });
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, path.join(root, "feeds"));
    expect(() => resolveWorkspaceOutputPath(root, "feeds/posts.jsonl", "x.jsonl")).toThrow(
      /escapes/
    );
  });

  it("accepts names that merely start with two dots", async () => {
    const root = await makeTempDir("mokun-collect-dots-");
    expect(resolveWorkspaceOutputPath(root, "..feeds/posts.jsonl", "x.jsonl").rel).toBe(
      "..feeds/posts.jsonl"
    );
  });
});

describe("handleWebCollect in a chat session root", () => {
  it("writes artifacts/ collections under the session root and reports the same path", async () => {
    const root = path.join(await makeTempDir("mokun-collect-write-"), "chats", "sess-collect");
    const deps: WebToolHandlerDeps = {
      workspaceRoot: root,
      webSearch: {
        search: async () => "",
        fetchUrl: async () =>
          webFetchPageFromContent(
            "# Title\n\nA collected paragraph that is long enough.",
            "https://example.com"
          )
      }
    };

    const parsed = JSON.parse(
      await handleWebCollect(
        root,
        {
          url: "https://example.com",
          path: "artifacts/feeds/posts.jsonl",
          use_crawl4ai: false,
          max_items: 2
        },
        deps
      )
    ) as { success: boolean; output_path: string; summary_path: string };

    expect(parsed.success).toBe(true);
    expect(parsed.output_path).toBe("artifacts/feeds/posts.jsonl");
    expect(parsed.summary_path).toBe("artifacts/feeds/posts.summary.json");
    const { readFile } = await import("node:fs/promises");
    await expect(
      readFile(path.join(root, "artifacts", "feeds", "posts.jsonl"), "utf8")
    ).resolves.toContain("example.com");
  });
});

describe("handleWebCollect page fetch failures", () => {
  const goPage = "Error handling in Go\n\n## Values\n\nErrors are values you check explicitly.";
  type Summary = {
    success: boolean;
    error?: string;
    record_count: number;
    dynamic_browser_recommended: boolean;
    pages: Array<{ url: string; markdown_chars: number; error?: string }>;
  };

  async function collect(pages: Record<string, WebFetchPageResult>): Promise<Summary> {
    const root = await makeTempDir("mokun-collect-failure-");
    const deps: WebToolHandlerDeps = {
      workspaceRoot: root,
      webSearch: { search: async () => "", fetchUrl: async (url) => pages[url]! }
    };
    return JSON.parse(
      await handleWebCollect(root, { urls: Object.keys(pages), use_crawl4ai: false }, deps)
    ) as Summary;
  }

  it("collects a page whose text starts with the word Error", async () => {
    const url = "https://docs.example.com/go-errors";
    const summary = await collect({ [url]: webFetchPageFromContent(goPage, url) });
    expect(summary.success).toBe(true);
    expect(summary.record_count).toBeGreaterThan(0);
    expect(summary.pages[0]?.error).toBeUndefined();
  });

  it("reports success:false with each page's error when no URL could be fetched", async () => {
    const a = "https://gone.example.com/a";
    const b = "https://gone.example.com/b";
    const summary = await collect({
      [a]: webFetchErrorPage(a, "HTTP 404: Not Found"),
      [b]: webFetchErrorPage(b, "URL fetch failed: getaddrinfo ENOTFOUND")
    });
    expect(summary.success).toBe(false);
    expect(summary.error).toContain("HTTP 404: Not Found");
    expect(summary.error).toContain("ENOTFOUND");
    expect(summary.dynamic_browser_recommended).toBe(false);
    expect(summary.pages.map((page) => page.error)).toEqual([
      "HTTP 404: Not Found",
      "URL fetch failed: getaddrinfo ENOTFOUND"
    ]);
  });

  it("keeps the dynamic-browser hint for a page that fetched but was empty", async () => {
    const url = "https://spa.example.com/";
    const summary = await collect({ [url]: webFetchPageFromContent("", url) });
    expect(summary.success).toBe(true);
    expect(summary.dynamic_browser_recommended).toBe(true);
    expect(summary.pages[0]?.error).toBeUndefined();
  });

  it("stays successful when only some URLs fail, and names the failed one", async () => {
    const ok = "https://docs.example.com/ok";
    const bad = "https://docs.example.com/bad";
    const summary = await collect({
      [ok]: webFetchPageFromContent(goPage, ok),
      [bad]: webFetchErrorPage(bad, "HTTP 500")
    });
    expect(summary.success).toBe(true);
    expect(summary.pages.find((page) => page.url === bad)?.error).toBe("HTTP 500");
  });
});

describe("handleWebCollect through the write plane", () => {
  const page = webFetchPageFromContent(
    "# Title\n\nA collected paragraph that is long enough to count.",
    "https://example.com"
  );

  function depsWith(root: string, recorded: string[]): WebToolHandlerDeps {
    return {
      workspaceRoot: root,
      deliverableScope: { sessionId: "sess-collect" },
      checkpointManager: { recordBeforeWrite: (filePath) => void recorded.push(filePath) },
      webSearch: { search: async () => "", fetchUrl: async () => page }
    };
  }

  it("keeps a chat's off-scope output under artifacts/ and checkpoints every file it writes", async () => {
    const root = path.join(await makeTempDir("mokun-collect-scope-"), "chats", "sess-collect");
    const recorded: string[] = [];
    const parsed = JSON.parse(
      await handleWebCollect(
        root,
        { url: "https://example.com", path: "notes/posts.jsonl", use_crawl4ai: false },
        depsWith(root, recorded)
      )
    ) as { success: boolean; output_path: string };

    expect(parsed.output_path).toBe("artifacts/notes/posts.jsonl");
    expect(recorded).toEqual(
      expect.arrayContaining([
        "artifacts/notes/posts.jsonl",
        "artifacts/notes/posts.summary.json",
        "artifacts/notes/posts.raw.md",
        "artifacts/notes/posts.dynamic.raw.json"
      ])
    );
  });

  it("refuses an output that leaves the workspace", async () => {
    const root = await makeTempDir("mokun-collect-out-");
    const parsed = JSON.parse(
      await handleWebCollect(
        root,
        { url: "https://example.com", path: "/etc/collected.jsonl", use_crawl4ai: false },
        depsWith(root, [])
      )
    ) as { success: boolean; error: string };
    expect(parsed.success).toBe(false);
    expect(parsed.error).toMatch(/escapes/);
  });
});
