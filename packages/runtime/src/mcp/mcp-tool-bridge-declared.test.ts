/** What the bridge records about a tool's effect: only what the server declared. */

import { describe, expect, it, vi } from "vitest";

import { McpToolBridge } from "./mcp-tool-bridge.js";
import type { HttpMcpClient } from "./mcp-client.js";
import { mcpToolHint } from "../tools/mcp-tool-policy.js";

function client(
  readOnly: boolean,
  tools: Array<{ name: string; annotations?: Record<string, boolean> }>
): HttpMcpClient {
  return {
    id: "team-notes",
    readOnly,
    deadlineMs: () => 30_000,
    sdkClient: { getServerCapabilities: () => ({}) },
    listTools: async () => tools.map((t) => ({ ...t, inputSchema: { type: "object" } })),
    callTool: vi.fn(async () => "ok"),
    disconnect: async () => undefined
  } as unknown as HttpMcpClient;
}

async function bridged(
  readOnly: boolean,
  tools: Array<{ name: string; annotations?: Record<string, boolean> }>
) {
  const bridge = new McpToolBridge();
  bridge.addClient(client(readOnly, tools));
  return new Map((await bridge.getTools()).map((t) => [t.name.replace("mcp_team-notes_", ""), t]));
}

describe("bridged tool declaration", () => {
  it("carries a hint only where the server declared one", async () => {
    const tools = await bridged(false, [
      { name: "find", annotations: { readOnlyHint: true } },
      { name: "append", annotations: { destructiveHint: false } },
      { name: "purge", annotations: { destructiveHint: true } },
      { name: "poke" }
    ]);
    const view = (name: string) => mcpToolHint(tools.get(name)!);
    expect(view("find")).toBe("reads");
    expect(view("append")).toBeUndefined();
    expect(view("purge")).toBe("destructive");
    expect(view("poke")).toBeUndefined();
  });

  it("counts a host-declared read-only server as saying it only reads", async () => {
    const tools = await bridged(true, [{ name: "poke" }]);
    expect(mcpToolHint(tools.get("poke")!)).toBe("reads");
  });
});
