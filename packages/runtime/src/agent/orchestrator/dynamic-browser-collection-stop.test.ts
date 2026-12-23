import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { runDynamicBrowserCollection } from "./dynamic-browser-collection.js";

const stop = new AbortController();

vi.mock("../../tools/definitions/handlers/web-tool-handlers.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runCrawl4AiDeepCollect: () => {
    setImmediate(() => stop.abort());
    return new Promise<never>(() => undefined);
  }
}));

describe("dynamic collection stopped mid-crawl", () => {
  it("returns at once and writes nothing", async () => {
    const root = makeTempDirSync("mokun-collect-stop-");
    const file = (name: string) => ({ abs: path.join(root, name), rel: name });

    const result = await runDynamicBrowserCollection({
      webCollectResult: JSON.stringify({
        success: true,
        dynamic_browser_recommended: true,
        url: "https://example.com/feed"
      }),
      orchestratorId: "orch-1",
      registry: { all: () => [] } as never,
      middlewares: [],
      activeToolSnapshot: undefined,
      eventEmitter: { emit: () => {} } as never,
      targets: {
        output: file("records.jsonl"),
        summary: file("summary.json"),
        dynamicRaw: file("raw.json")
      },
      abortSignal: stop.signal
    });

    expect(result).toBeNull();
    expect(existsSync(path.join(root, "records.jsonl"))).toBe(false);
  });
});
