import { rm } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { handleWebScrape } from "../definitions/handlers/web-scrape-handler.js";
import { handleWebMonitor } from "../definitions/handlers/web-monitor-handler.js";
import { webFetchErrorPage, webFetchPageFromContent } from "./web-fetch-result.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("web_scrape / web_monitor", () => {
  it("scrapes headings from fetched markdown", async () => {
    const result = JSON.parse(
      await handleWebScrape(
        "/tmp",
        { url: "https://example.com/page" },
        {
          workspaceRoot: "/tmp",
          webSearch: {
            search: async () => "",
            fetchUrl: async () =>
              webFetchPageFromContent(
                "# Title\n\n## Section\n\nA paragraph that is long enough to keep.",
                "https://example.com/page"
              )
          }
        }
      )
    ) as { success: boolean; count: number; records: Array<{ kind: string }> };
    expect(result.success).toBe(true);
    expect(result.count).toBeGreaterThan(0);
    expect(result.records.some((record) => record.kind === "heading")).toBe(true);
  });

  it("snapshots a page and reports a change on the second fetch", async () => {
    const root = await makeTempDir("mokun-monitor-");
    try {
      const deps = {
        workspaceRoot: root,
        webSearch: {
          search: async () => "",
          fetchUrl: async () => webFetchPageFromContent("# v1", "https://example.com/watch")
        }
      };
      const first = JSON.parse(
        await handleWebMonitor(root, { url: "https://example.com/watch" }, deps)
      ) as { changed: boolean; currentHash: string };
      expect(first.changed).toBe(true);
      deps.webSearch.fetchUrl = async () =>
        webFetchPageFromContent("# v2 changed", "https://example.com/watch");
      const second = JSON.parse(
        await handleWebMonitor(root, { url: "https://example.com/watch" }, deps)
      ) as { changed: boolean; previousHash: string; currentHash: string };
      expect(second.changed).toBe(true);
      expect(second.previousHash).toBe(first.currentHash);
      expect(second.currentHash).not.toBe(first.currentHash);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("reads pages that start with the word Error and reports a real failure by its message", async () => {
    const root = await makeTempDir("mokun-scrape-error-");
    const goPage = "Error handling in Go\n\n## Values\n\nErrors are values you check explicitly.";
    const deps = (page: ReturnType<typeof webFetchPageFromContent>) => ({
      workspaceRoot: root,
      webSearch: { search: async () => "", fetchUrl: async () => page }
    });
    const url = "https://example.com/go";
    const ok = webFetchPageFromContent(goPage, url);
    const failed = webFetchErrorPage(url, "HTTP 404: Not Found");

    expect(JSON.parse(await handleWebScrape(root, { url }, deps(ok))).success).toBe(true);
    expect(JSON.parse(await handleWebMonitor(root, { url }, deps(ok))).success).toBe(true);
    for (const result of [
      await handleWebScrape(root, { url: `${url}?x` }, deps(failed)),
      await handleWebMonitor(root, { url: `${url}?y` }, deps(failed))
    ]) {
      expect(JSON.parse(result)).toMatchObject({ success: false, error: "HTTP 404: Not Found" });
    }
  });
});
