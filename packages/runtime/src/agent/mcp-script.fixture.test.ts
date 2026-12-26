/**
 * `run_mcp_script` end to end over a real stdio MCP server (2026-07-28 only,
 * so the era fall-forward is on the path too): the bridge's tools, the
 * controller half, the nested-call channel and the sandbox together.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { StdioMcpClient } from "../mcp/mcp-client.js";
import { McpToolBridge } from "../mcp/mcp-tool-bridge.js";
import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import type { McpCapabilityTool } from "../tools/mcp-capability-search.js";
import { runWithNestedToolCalls } from "../utils/tool-call-context.js";
import type { McpCapabilityStateHost } from "./composer/mcp-capability-tools.js";
import { runMcpScriptForTask } from "./controller/mcp-script-tool.js";
import { bindNestedToolCalls } from "./nested-tool-calls.js";

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../mcp/fixtures");

describe("run_mcp_script over a live stdio server", () => {
  const bridge = new McpToolBridge();
  let tools: McpCapabilityTool[] = [];

  beforeAll(async () => {
    bridge.addClient(
      new StdioMcpClient({
        id: "echo",
        command: process.execPath,
        args: [path.join(FIXTURES, "mcp-modern-only-server.mjs")],
        cwd: FIXTURES,
        timeoutMs: 15_000
      })
    );
    await bridge.initialize();
    tools = (await bridge.getTools()).map((tool) => ({ ...tool, serverId: "echo" }));
  }, 30_000);

  afterAll(async () => {
    await bridge.shutdown();
  });

  it("chains the server's tool and returns only the program's value", async () => {
    const judged: ProviderToolCall[] = [];
    const host: McpCapabilityStateHost = {
      deps: {
        mcpTools: tools,
        mcpConfiguredServerNames: ["echo"]
      } as McpCapabilityStateHost["deps"],
      getTaskEnabledMcpServers: () => new Set(),
      getDeferredBuiltinTools: () => [],
      getToolDiagnostics: () =>
        ({ visibleToolNames: [] }) as unknown as ReturnType<
          McpCapabilityStateHost["getToolDiagnostics"]
        >,
      resolveMcpUnavailableServers: () => []
    };
    const nested = bindNestedToolCalls(
      [(next) => async (call) => (judged.push(call), next(call))],
      undefined,
      undefined
    );
    const output = await runWithNestedToolCalls(nested, () =>
      runMcpScriptForTask(host, {
        code: `
          const words = ["seed", "sprout", "bloom"];
          const echoed = [];
          for (const word of words) echoed.push(await mcp.call("echo/echo", { text: word }));
          return echoed.join(" > ");
        `
      })
    );
    expect(JSON.parse(output)).toEqual({
      success: true,
      result: "seed > sprout > bloom",
      calls: 3
    });
    expect(judged.map((call) => call.function.name)).toEqual([
      "mcp_echo_echo",
      "mcp_echo_echo",
      "mcp_echo_echo"
    ]);
  });
});
