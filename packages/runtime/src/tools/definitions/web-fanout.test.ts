/**
 * Fan-out tool tests: multi-query web_search, multi-url web_fetch with the
 * speculative prefetch cache, and multi-path workspace_read.
 */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { RESEARCH_NOTES_REL } from "../web/web-research-ledger.js";
import { webFetchPageFromContent } from "../web/web-fetch-result.js";
import { executeBuiltinTool } from "./handlers/builtin-tool-executor.js";
import { makeTempDir } from "@mokun/core/test-support";

async function tmpRoot(): Promise<string> {
  return await makeTempDir("mokun-fanout-");
}

function makeDeps(workspaceRoot: string) {
  const searchCalls: string[] = [];
  const searchOptions: Array<Record<string, unknown> | undefined> = [];
  const fetchCalls: string[] = [];
  const deps = {
    workspaceRoot,
    webSearch: {
      search: async (query: string, options?: Record<string, unknown>) => {
        searchCalls.push(query);
        searchOptions.push(options);
        return JSON.stringify([
          {
            title: `Result for ${query}`,
            url: `https://example.test/${encodeURIComponent(query)}`,
            snippet: "…"
          }
        ]);
      },
      fetchUrl: async (url: string) => {
        fetchCalls.push(url);
        return webFetchPageFromContent(`CONTENT OF ${url}`, url);
      }
    }
  };
  return { deps: deps as never, searchCalls, searchOptions, fetchCalls };
}

function call(name: string, args: Record<string, unknown>) {
  return {
    id: `call-${Math.random().toString(36).slice(2, 8)}`,
    type: "function" as const,
    function: { name, arguments: JSON.stringify(args) }
  };
}

describe("web_search fan-out", () => {
  it("runs multiple queries in one call and groups results", async () => {
    const root = await tmpRoot();
    const { deps, searchCalls } = makeDeps(root);
    const result = await executeBuiltinTool(
      deps,
      call("web_search", { queries: ["alpha topic", "beta topic", "gamma topic"] })
    );
    expect(searchCalls).toHaveLength(3);
    expect(result).toContain('query 1: "alpha topic"');
    expect(result).toContain('query 3: "gamma topic"');
  });

  it("stays backward compatible with a single query", async () => {
    const root = await tmpRoot();
    const { deps, searchCalls } = makeDeps(root);
    const result = await executeBuiltinTool(deps, call("web_search", { query: "solo" }));
    expect(searchCalls).toEqual(["solo"]);
    expect(result).toContain("Result for solo");
  });

  it("passes max_results through to the search backend", async () => {
    const root = await tmpRoot();
    const { deps, searchOptions } = makeDeps(root);
    await executeBuiltinTool(deps, call("web_search", { query: "fast lookup", max_results: 4 }));
    expect(searchOptions[0]).toMatchObject({ maxResults: 4 });
  });

  it("caps speculative prefetch across batched searches", async () => {
    const root = await tmpRoot();
    const fetchCalls: string[] = [];
    const deps = {
      workspaceRoot: root,
      webSearch: {
        search: async (query: string) =>
          JSON.stringify(
            Array.from({ length: 3 }, (_, index) => ({
              title: `${query} ${index}`,
              url: `https://example.test/${encodeURIComponent(query)}/${index}`,
              snippet: "…"
            }))
          ),
        fetchUrl: async (url: string) => {
          fetchCalls.push(url);
          return `CONTENT OF ${url}`;
        }
      }
    };

    await executeBuiltinTool(
      deps as never,
      call("web_search", { queries: ["alpha", "beta", "gamma"] })
    );
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(fetchCalls.length).toBeLessThanOrEqual(6);
  });
});

describe("web_fetch fan-out + prefetch cache", () => {
  it("fetches multiple urls concurrently with labeled sections", async () => {
    const root = await tmpRoot();
    const { deps } = makeDeps(root);
    const result = await executeBuiltinTool(
      deps,
      call("web_fetch", {
        urls: ["https://a.fanout-test/x", "https://b.fanout-test/y"],
        notes_path: RESEARCH_NOTES_REL
      })
    );
    expect(result).toContain("=== https://a.fanout-test/x ===");
    expect(result).toContain("CONTENT OF https://b.fanout-test/y");
    expect(result).toContain(RESEARCH_NOTES_REL);
    const notes = await readFile(path.join(root, RESEARCH_NOTES_REL), "utf8");
    expect(notes).toContain("https://a.fanout-test/x");
  });

  it("accepts serialized url arrays from local models", async () => {
    const root = await tmpRoot();
    const { deps } = makeDeps(root);
    const result = await executeBuiltinTool(
      deps,
      call("web_fetch", { url: '["https://a.fanout-test/x","https://b.fanout-test/y"]' })
    );
    expect(result).toContain("=== https://a.fanout-test/x ===");
    expect(result).toContain("CONTENT OF https://b.fanout-test/y");
    // A project keeps no ledger unless the call names one.
    expect(result).not.toContain(RESEARCH_NOTES_REL);
  });

  it("serves a prefetched search hit from cache without a second network call", async () => {
    const root = await tmpRoot();
    const { deps, fetchCalls } = makeDeps(root);
    const unique = `prefetch-${Date.now()}`;

    // Search triggers background prefetch of its top result URL.
    await executeBuiltinTool(deps, call("web_search", { query: unique }));
    // Give the fire-and-forget prefetch a moment to land in the cache.
    await new Promise((resolve) => setTimeout(resolve, 25));
    const prefetched = fetchCalls.length;
    expect(prefetched).toBeGreaterThanOrEqual(1);

    // Fetching the same URL must now hit the cache — no new fetch call.
    const url = `https://example.test/${encodeURIComponent(unique)}`;
    const result = await executeBuiltinTool(deps, call("web_fetch", { url }));
    expect(result).toContain(`CONTENT OF ${url}`);
    expect(fetchCalls.length).toBe(prefetched);
  });

  it("skips local-model digest when fetched content already fits the result budget", async () => {
    const root = await tmpRoot();
    let digestCalls = 0;
    const content = "x".repeat(3_000);
    const deps = {
      workspaceRoot: root,
      webSearch: {
        search: async () => "[]",
        fetchUrl: async () => webFetchPageFromContent(content, "https://example.test/page")
      },
      summarizeWebContent: async () => {
        digestCalls += 1;
        return "digest";
      }
    };

    const result = await executeBuiltinTool(
      deps as never,
      call("web_fetch", { url: "https://example.test/page", goal: "quick answer" })
    );

    expect(result).toContain(content);
    expect(digestCalls).toBe(0);
  });

  it("prepends redirect metadata to single-url fetch output", async () => {
    const root = await tmpRoot();
    const deps = {
      workspaceRoot: root,
      webSearch: {
        search: async () => "[]",
        fetchUrl: async (url: string) =>
          webFetchPageFromContent("# Intro", url, "https://docs.example.com/intro")
      }
    };
    const result = await executeBuiltinTool(
      deps as never,
      call("web_fetch", {
        url: "https://docs.example.com/auto-mode",
        goal: "model controls"
      })
    );
    expect(result).toContain(
      "[redirected: https://docs.example.com/auto-mode → https://docs.example.com/intro]"
    );
    expect(result).toContain("# Intro");
  });
});

describe("web_collect", () => {
  it("persists a JSONL ledger, summary, and raw markdown using fetch fallback", async () => {
    const root = await tmpRoot();
    const { deps } = makeDeps(root);
    const result = await executeBuiltinTool(
      deps,
      call("web_collect", {
        url: "https://example.test/profile",
        goal: "collect profile posts and links",
        max_items: 10,
        path: "collections/profile.jsonl",
        use_crawl4ai: false
      })
    );
    const parsed = JSON.parse(result) as {
      success: boolean;
      output_path: string;
      summary_path: string;
      raw_markdown_path: string;
      record_count: number;
      engines: string[];
    };

    expect(parsed.success).toBe(true);
    expect(parsed.output_path).toBe("collections/profile.jsonl");
    expect(parsed.summary_path).toBe("collections/profile.summary.json");
    expect(parsed.raw_markdown_path).toBe("collections/profile.raw.md");
    expect(parsed.engines).toEqual(["web_fetch"]);
    expect(parsed.record_count).toBeGreaterThan(0);

    const ledger = await readFile(path.join(root, parsed.output_path), "utf8");
    const summary = await readFile(path.join(root, parsed.summary_path), "utf8");
    const raw = await readFile(path.join(root, parsed.raw_markdown_path), "utf8");
    expect(ledger).toContain("https://example.test/profile");
    expect(summary).toContain("collect profile posts and links");
    expect(raw).toContain("CONTENT OF https://example.test/profile");
  });

  it("reports declared fields no record carries, whatever language the goal is in", async () => {
    const root = await tmpRoot();
    const { deps } = makeDeps(root);
    const result = await executeBuiltinTool(
      deps,
      call("web_collect", {
        url: "https://example.test/profile",
        goal: "収集: 投稿といいね数",
        fields: ["いいね"],
        path: "collections/declared.jsonl",
        use_crawl4ai: false
      })
    );
    const parsed = JSON.parse(result) as {
      fields_requested?: string[];
      fields_missing?: string[];
      attention?: string;
    };
    expect(parsed.fields_requested).toEqual(["いいね"]);
    expect(parsed.fields_missing).toEqual(["いいね"]);
    expect(parsed.attention).toContain("いいね");
  });
});

describe("workspace_read multi-path fan-out", () => {
  it("reads several files in one call with labeled sections", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "one.txt"), "first file body", "utf8");
    await writeFile(path.join(root, "two.txt"), "second file body", "utf8");
    const { deps } = makeDeps(root);

    const result = await executeBuiltinTool(
      deps,
      call("workspace_read", { paths: ["one.txt", "two.txt"] })
    );
    expect(result).toContain("=== one.txt ===");
    expect(result).toContain("first file body");
    expect(result).toContain("=== two.txt ===");
    expect(result).toContain("second file body");
  });

  it("reports missing files inline without failing the batch", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "real.txt"), "exists", "utf8");
    const { deps } = makeDeps(root);

    const result = await executeBuiltinTool(
      deps,
      call("workspace_read", { paths: ["real.txt", "ghost.txt"] })
    );
    expect(result).toContain("exists");
    expect(result).toContain("=== ghost.txt ===");
    expect(result).toContain("Error:");
  });
});
