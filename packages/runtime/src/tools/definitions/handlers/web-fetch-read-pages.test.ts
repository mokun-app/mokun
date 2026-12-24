import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  webFetchErrorPage,
  webFetchPageFromContent,
  type WebFetchPageResult
} from "../../web/web-fetch-result.js";
import { WEB_DIGEST_NOT_RELEVANT } from "../../web/web-digest.js";
import { handleWebFetch, readWebPages } from "./web-fetch-handler.js";

function deps(
  workspaceRoot: string,
  pages: Record<string, string | WebFetchPageResult>,
  digest?: (content: string) => string | null
) {
  return {
    workspaceRoot,
    webFetchEngine: "static" as const,
    ...(digest ? { summarizeWebContent: async (content: string) => digest(content) } : {}),
    webSearch: {
      search: async () => "[]",
      fetchUrl: async (url: string) =>
        typeof pages[url] === "string"
          ? webFetchPageFromContent(pages[url], url)
          : (pages[url] ?? webFetchPageFromContent("", url))
    }
  };
}

describe("readWebPages", () => {
  it("classifies each page: read, not relevant, blocked, failed", async () => {
    const root = await makeTempDir("mokun-readpages-");
    const pages = {
      "https://ok.test/": "# Good page\n\n" + "relevant text ".repeat(600),
      "https://off.test/": "# Off\n\n" + "OFFTOPIC ".repeat(900),
      "https://wall.test/": "Just a moment... Checking your browser",
      "https://err.test/": webFetchErrorPage("https://err.test/", "HTTP 404: Not Found"),
      "https://go.test/": "Error handling in Go\n\nErrors are values you check explicitly."
    };
    const reads = await readWebPages(
      root,
      Object.keys(pages),
      "goal",
      deps(root, pages, (content) =>
        content.includes("OFFTOPIC") ? WEB_DIGEST_NOT_RELEVANT : "- fact"
      )
    );
    expect(reads.map((read) => read.status)).toEqual([
      "read",
      "not_relevant",
      "blocked",
      "failed",
      "read"
    ]);
    expect(reads[3]!.excerpt).toMatch(/^Error: HTTP 404: Not Found \(the page is gone/);
    expect(reads[4]!.excerpt).toContain("Errors are values");
    expect(reads[0]!.title).toBe("Good page");
    expect(reads[0]!.excerpt).toContain("- fact");
  });

  it("selects goal passages for the raw excerpt of a long page without a digester", async () => {
    const root = await makeTempDir("mokun-readpages-");
    const body = [
      "# Report",
      ...Array.from(
        { length: 40 },
        (_, index) => `Chapter ${index}: ${"general narrative text. ".repeat(30)}`
      ),
      "Warranty: the battery warranty lasts eight years or 160000 km.",
      ...Array.from(
        { length: 20 },
        (_, index) => `Annex ${index}: ${"general narrative text. ".repeat(30)}`
      )
    ].join("\n\n");
    const output = await handleWebFetch(
      root,
      { url: "https://long.test/", goal: "battery warranty years" },
      deps(root, { "https://long.test/": body })
    );
    expect(output).toContain("battery warranty lasts eight years");
    expect(output).toContain("passages chosen for the goal");
  });
});
