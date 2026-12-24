import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../tools/web/web-search.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../tools/web/web-search.js")>()),
  validateFetchUrl: () => ({ ok: true })
}));

import { handleWebCollect } from "../../tools/definitions/handlers/web-collect-handler.js";
import { makeWorkspaceGrant } from "../../tools/definitions/handlers/sandbox-roots.js";
import { toRegisteredTool, ToolRegistry } from "../tool-registry.js";
import { AgentEventEmitter } from "../events.js";
import { runDynamicBrowserCollection } from "./dynamic-browser-collection.js";
import { executeToolCalls } from "./tool-executor.js";

const THIN_PAGE = { content: "# Feed\n\nnothing", status: 200, url: "https://feed.example.test/" };

async function collectInGrantedFolder() {
  const base = await makeTempDir("mokun-dyn-collect-");
  const root = path.join(base, "chat");
  const folder = path.join(base, "project");
  mkdirSync(root, { recursive: true });
  mkdirSync(folder, { recursive: true });
  const registry = new ToolRegistry();
  registry.register(
    toRegisteredTool({
      name: "web_collect",
      execute: (args) =>
        handleWebCollect(root, JSON.parse(args) as Record<string, unknown>, {
          workspaceRoot: root,
          webSearch: {
            search: async () => "",
            fetchUrl: async () => THIN_PAGE as never
          },
          grants: [makeWorkspaceGrant("working-folder", folder, "write")],
          deliverableScope: { sessionId: "chat-1" }
        })
    })
  );
  const [result] = await executeToolCalls(
    [
      {
        id: "c1",
        type: "function",
        function: {
          name: "web_collect",
          arguments: JSON.stringify({
            url: "https://feed.example.test/",
            use_crawl4ai: false,
            path: "feed/out.jsonl"
          })
        }
      }
    ],
    registry,
    []
  );
  return { base, root, folder, result: result! };
}

function browserRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(toRegisteredTool({ name: "browser_navigate", execute: async () => "ok" }));
  registry.register(
    toRegisteredTool({
      name: "browser_evaluate",
      execute: async () =>
        JSON.stringify({
          title: "Feed",
          records: [1, 2, 3].map((n) => ({
            kind: "dom_item",
            source_url: "https://feed.example.test/",
            text: `entry number ${n} with enough text`,
            url: `https://feed.example.test/p/${n}`,
            metrics: {}
          }))
        })
    })
  );
  return registry;
}

function listFiles(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).sort() : [];
}

describe("browser-rendered collection follow-up targets", () => {
  it("writes exactly the three targets the handler resolved in a granted folder", async () => {
    const { root, folder, result } = await collectInGrantedFolder();
    expect(result.collectTargets?.output.abs).toBe(path.join(folder, "feed", "out.jsonl"));
    const before = listFiles(path.join(folder, "feed"));
    const dynamic = await runDynamicBrowserCollection({
      webCollectResult: result.content,
      orchestratorId: "o1",
      registry: browserRegistry(),
      middlewares: [],
      activeToolSnapshot: undefined,
      eventEmitter: new AgentEventEmitter(),
      targets: result.collectTargets
    });
    const summary = JSON.parse(dynamic ?? "{}") as { output_path: string; record_count: number };
    expect(summary.record_count).toBe(3);
    expect(path.resolve(summary.output_path)).toBe(path.join(folder, "feed", "out.jsonl"));
    const after = listFiles(path.join(folder, "feed"));
    expect(after).toEqual(
      [...new Set([...before, "out.jsonl", "out.summary.json", "out.dynamic.raw.json"])].sort()
    );
    expect(
      readFileSync(path.join(folder, "feed", "out.jsonl"), "utf8")
        .trim()
        .split("\n")
    ).toHaveLength(3);
    expect(listFiles(root)).not.toContain("feed");
  });

  it("writes nothing and leaves the static result when no targets were handed over", async () => {
    const { folder, result } = await collectInGrantedFolder();
    const before = listFiles(path.join(folder, "feed"));
    const ledger = readFileSync(path.join(folder, "feed", "out.jsonl"), "utf8");
    const dynamic = await runDynamicBrowserCollection({
      webCollectResult: result.content,
      orchestratorId: "o1",
      registry: browserRegistry(),
      middlewares: [],
      activeToolSnapshot: undefined,
      eventEmitter: new AgentEventEmitter(),
      targets: undefined
    });
    expect(dynamic).toBeNull();
    expect(listFiles(path.join(folder, "feed"))).toEqual(before);
    expect(readFileSync(path.join(folder, "feed", "out.jsonl"), "utf8")).toBe(ledger);
  });
});
