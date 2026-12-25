/**
 * Live progress of the web stack's shared steps (`display-catalog/tool-progress.ts`):
 * crawl graph, collect loop, page digest and the rendering engines. Every
 * web tool (and deep_research) reaches pages through these, so each reports
 * once here instead of per tool.
 */
import { chmod, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { crawlFetchGraph } from "./web-fetch-crawl.js";
import { webFetchPageFromContent } from "./web-fetch-result.js";
import { processWebFetchPage } from "../definitions/handlers/web-fetch-digest.js";
import { handleWebCollect } from "../definitions/handlers/web-collect-handler.js";
import { runDonsetchFetch } from "../definitions/handlers/web-donsetch.js";
import { runWithToolProgress } from "../../display-catalog/tool-progress.js";

async function activitiesOf<T>(fn: () => Promise<T>): Promise<{ value: T; activities: string[] }> {
  const activities: string[] = [];
  const value = await runWithToolProgress((update) => {
    if (update.activity) activities.push(update.activity);
  }, fn);
  return { value, activities };
}

const previousDonsetch = process.env.MOKUN_DONSETCH_BIN;
const previousStateDir = process.env.MOKUN_DONSETCH_STATE_DIR;
afterEach(() => {
  if (previousDonsetch === undefined) delete process.env.MOKUN_DONSETCH_BIN;
  else process.env.MOKUN_DONSETCH_BIN = previousDonsetch;
  if (previousStateDir === undefined) delete process.env.MOKUN_DONSETCH_STATE_DIR;
  else process.env.MOKUN_DONSETCH_STATE_DIR = previousStateDir;
});

describe("web stack progress", () => {
  it("crawl graph names each page, its depth and the cap", async () => {
    const { activities } = await activitiesOf(() =>
      crawlFetchGraph({
        startUrls: ["https://www.example.com/a"],
        maxDepth: 1,
        maxPages: 3,
        sameHost: true,
        fetchUrl: async (url) =>
          webFetchPageFromContent(
            url.endsWith("/a") ? "[b](https://www.example.com/b)" : "leaf",
            url
          )
      })
    );
    expect(activities).toEqual([
      "Crawling page 1 of up to 3 · depth 0 · example.com",
      "Crawling page 2 of up to 3 · depth 1 · example.com"
    ]);
  });

  it("collect names the page it is on", async () => {
    const root = await makeTempDir("mokun-collect-progress-");
    const { activities } = await activitiesOf(() =>
      handleWebCollect(
        root,
        { urls: ["https://a.example.com/list", "https://b.example.com/list"], use_crawl4ai: false },
        {
          workspaceRoot: root,
          webSearch: {
            search: async () => "[]",
            fetchUrl: async (url: string) =>
              webFetchPageFromContent(`# List\n- item at ${url}`, url)
          }
        } as never
      )
    );
    expect(activities).toEqual([
      "Collecting page 1 of 2 · a.example.com",
      "Collecting page 2 of 2 · b.example.com"
    ]);
  });

  it("digesting a long page says which page the model is summarizing", async () => {
    const root = await makeTempDir("mokun-digest-progress-");
    const { activities } = await activitiesOf(() =>
      processWebFetchPage("word ".repeat(40_000), "https://www.pitchfork.com/review", "facts", {
        workspaceRoot: root,
        webSearch: {
          search: async () => "[]",
          fetchUrl: async () => webFetchPageFromContent("", "")
        },
        summarizeWebContent: async () => "digest"
      } as never)
    );
    expect(activities).toEqual(["Summarizing pitchfork.com"]);
  });

  it("donsetch says whether it loads or renders the page in a browser", async () => {
    const dir = await makeTempDir("mokun-donsetch-progress-");
    const fake = path.join(dir, "donsetch");
    await writeFile(
      fake,
      `#!/bin/sh\necho '{"ok":true,"content":"# Page","meta":{"tier":"http"}}'\n`
    );
    await chmod(fake, 0o755);
    process.env.MOKUN_DONSETCH_BIN = fake;
    process.env.MOKUN_DONSETCH_STATE_DIR = await makeTempDir("mokun-donsetch-home-");

    const auto = await activitiesOf(() => runDonsetchFetch("https://www.paste.com/x"));
    expect(auto.value?.markdown).toBe("# Page");
    expect(auto.activities).toEqual(["Loading paste.com"]);

    const ghost = await activitiesOf(() =>
      runDonsetchFetch("https://www.paste.com/x", { tier: "2" })
    );
    expect(ghost.activities).toEqual(["Rendering paste.com in a browser"]);
  });
});
