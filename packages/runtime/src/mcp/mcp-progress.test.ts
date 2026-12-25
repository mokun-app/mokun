import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { McpToolBridge } from "./mcp-tool-bridge.js";
import { StdioMcpClient, mcpProgressActivity } from "./mcp-client.js";
import { runWithToolProgress, type ToolProgressUpdate } from "../display-catalog/tool-progress.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

describe("mcpProgressActivity", () => {
  it("joins the server message and its count", () => {
    expect(mcpProgressActivity({ progress: 2, total: 5, message: "Indexing" })).toBe(
      "Indexing (2 of 5)"
    );
    expect(mcpProgressActivity({ progress: 2, total: 5 })).toBe("Step 2 of 5");
    expect(mcpProgressActivity({ progress: 40, message: "Crawling" })).toBe("Crawling");
    expect(mcpProgressActivity({ progress: 40 })).toBeNull();
  });
});

describe("MCP notifications/progress → tool progress", () => {
  it("shows a server's progress on the running step", async () => {
    const client = new StdioMcpClient({
      id: "progress-fixture",
      command: process.execPath,
      args: [path.join(HERE, "fixtures", "mcp-progress-server.mjs")],
      cwd: HERE,
      timeoutMs: 15_000
    });
    const bridge = new McpToolBridge();
    bridge.addClient(client);
    try {
      await bridge.initialize();
      const tool = (await bridge.getTools()).find((t) => t.name.endsWith("slow_count"));
      expect(tool).toBeTruthy();

      const updates: ToolProgressUpdate[] = [];
      const observed = await runWithToolProgress(
        (update) => updates.push(update),
        () => tool!.execute("{}")
      );
      expect(observed).toContain("counted");
      expect(updates.map((update) => update.activity)).toEqual([
        "Counting (1 of 3)",
        "Counting (2 of 3)",
        "Counting (3 of 3)"
      ]);

      // A call asks for progress even without a rail step: each update proves the job alive.
      expect(await tool!.execute("{}")).toContain("counted");
    } finally {
      await client.disconnect();
    }
  }, 30_000);

  it("keeps a call alive while its server reports progress, and cuts a silent one", async () => {
    // A 400 ms silence deadline: the live job runs ~900 ms but never goes quiet that long.
    const client = new StdioMcpClient({
      id: "progress-liveness-fixture",
      command: process.execPath,
      args: [path.join(HERE, "fixtures", "mcp-progress-server.mjs")],
      cwd: HERE,
      timeoutMs: 400
    });
    const bridge = new McpToolBridge();
    bridge.addClient(client);
    try {
      await bridge.initialize();
      const tools = await bridge.getTools();
      const live = tools.find((t) => t.name.endsWith("live_job"))!;
      const silent = tools.find((t) => t.name.endsWith("silent_job"))!;

      expect(await live.execute(JSON.stringify({ steps: 6, intervalMs: 150 }))).toContain(
        "job done"
      );
      await expect(silent.execute(JSON.stringify({ waitMs: 1_500 }))).rejects.toThrow(/timed out/i);
    } finally {
      await client.disconnect();
    }
  }, 30_000);
});
