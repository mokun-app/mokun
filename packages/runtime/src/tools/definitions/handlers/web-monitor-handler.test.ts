import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { webFetchPageFromContent } from "../../web/web-fetch-result.js";
import { handleWebMonitor } from "./web-monitor-handler.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";

function depsWith(root: string, recorded: string[], fetched: string[]): WebToolHandlerDeps {
  return {
    workspaceRoot: root,
    deliverableScope: { sessionId: "sess-monitor" },
    checkpointManager: { recordBeforeWrite: (filePath) => void recorded.push(filePath) },
    webSearch: {
      search: async () => "",
      fetchUrl: async (url) => {
        fetched.push(url);
        return webFetchPageFromContent("# Page\n\nfirst line\n", url);
      }
    }
  };
}

describe("handleWebMonitor", () => {
  it("rejects what only starts with http, and never fetches it", async () => {
    const root = await makeTempDir("mokun-monitor-url-");
    const fetched: string[] = [];
    for (const url of ["httpfoo://example.com/", "http:/", "ftp://example.com/"]) {
      const out = JSON.parse(await handleWebMonitor(root, { url }, depsWith(root, [], fetched)));
      expect(out.success).toBe(false);
    }
    expect(fetched).toEqual([]);
  });

  it("refuses an address the web tools may not reach", async () => {
    const root = await makeTempDir("mokun-monitor-ssrf-");
    const fetched: string[] = [];
    const out = JSON.parse(
      await handleWebMonitor(root, { url: "http://localhost:8080/" }, depsWith(root, [], fetched))
    );
    expect(out.success).toBe(false);
    expect(fetched).toEqual([]);
  });

  it("writes a chat's snapshot under artifacts/ and checkpoints it first", async () => {
    const root = path.join(await makeTempDir("mokun-monitor-scope-"), "chats", "sess-monitor");
    const recorded: string[] = [];
    const out = JSON.parse(
      await handleWebMonitor(
        root,
        { url: "https://example.com/news", path: "snapshots/news.json" },
        depsWith(root, recorded, [])
      )
    ) as { success: boolean; path: string };
    expect(out.path).toBe("artifacts/snapshots/news.json");
    expect(recorded).toEqual(["artifacts/snapshots/news.json"]);
    const stored = JSON.parse(await readFile(path.join(root, out.path), "utf8")) as {
      content: string;
    };
    expect(stored.content).toContain("first line");
  });
});
