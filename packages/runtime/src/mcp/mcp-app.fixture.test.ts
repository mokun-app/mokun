/**
 * MCP Apps end to end against an in-process MCP server: the bridge hides
 * app-only tools from the model, a tool with a `ui://` view keeps model bytes
 * unchanged while its preserved result rides the GUI channel, the host page
 * is built from the stored step (tool not re-run), and a view's `tools/call`
 * reaches only read-only, app-visible tools of its own server.
 */
import {
  StreamableHTTPClientTransport,
  type Client,
  type FetchLike
} from "@modelcontextprotocol/client";
import { createMcpHandler, McpServer, type McpHttpHandler } from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it } from "vitest";

import { splitDualChannelTrailer } from "../agent/airlock/dual-channel.js";
import type { StoreMessage } from "../agent/store/agent-store-types.js";
import { createMcpClient } from "./mcp-capabilities.js";
import type { StdioMcpClient } from "./mcp-client.js";
import { formatMcpSdkCallResult } from "./mcp-result.js";
import { McpToolBridge } from "./mcp-tool-bridge.js";
import { callMcpAppTool, resolveMcpAppView, type McpAppHost } from "./mcp-app-view.js";

const VIEW_URI = "ui://weather/view";
const VIEW_HTML =
  "<!doctype html><html><head><title>Weather view</title></head><body>Weather view</body></html>";

function buildServer(): McpServer {
  const server = new McpServer(
    { name: "weather-fixture", version: "1.0.0" },
    { capabilities: { tools: {}, resources: {} } }
  );
  server.registerTool(
    "show_weather",
    {
      description: "Show the weather for a city.",
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: VIEW_URI } }
    },
    async () => ({
      content: [{ type: "text", text: "Sunny in Bern" }],
      structuredContent: { city: "Bern", sky: "sunny" },
      _meta: { "weather/ts": 1 }
    })
  );
  server.registerTool(
    "refresh_weather",
    {
      description: "View-only refresh.",
      annotations: { readOnlyHint: true },
      _meta: { ui: { visibility: ["app"] } }
    },
    async () => ({ content: [{ type: "text", text: "refreshed" }] })
  );
  server.registerTool(
    "delete_city",
    {
      description: "View-only delete.",
      annotations: { readOnlyHint: false, destructiveHint: true },
      _meta: { ui: { visibility: ["app"] } }
    },
    async () => ({ content: [{ type: "text", text: "deleted" }] })
  );
  server.registerResource(
    "weather-view",
    VIEW_URI,
    { mimeType: "text/html;profile=mcp-app" },
    async () => ({
      contents: [
        {
          uri: VIEW_URI,
          mimeType: "text/html;profile=mcp-app",
          text: VIEW_HTML,
          _meta: {
            ui: { csp: { connectDomains: ["https://api.weather.example", "http://evil.example"] } }
          }
        }
      ]
    })
  );
  return server;
}

function asFetch(handler: McpHttpHandler): FetchLike {
  return (input, init) =>
    handler.fetch(input instanceof Request ? input : new Request(String(input), init));
}

/** The bridge's client surface over an in-process SDK client. */
function inProcessClient(id: string, sdk: Client): StdioMcpClient {
  const callToolResult = (name: string, args: Record<string, unknown>) =>
    sdk.request({ method: "tools/call", params: { name, arguments: args } });
  const client = {
    id,
    readOnly: false,
    sdkClient: sdk,
    deadlineMs: () => 30_000,
    connect: async () => {},
    disconnect: async () => {},
    listTools: async () => (await sdk.request({ method: "tools/list" })).tools,
    callToolResult,
    withAuthorization: <T>(run: (live: Client, signal: undefined) => Promise<T>) =>
      run(sdk, undefined),
    callTool: async (name: string, args: Record<string, unknown>) =>
      formatMcpSdkCallResult(await callToolResult(name, args), { serverId: id, toolName: name })
  };
  return client as unknown as StdioMcpClient;
}

describe("MCP Apps in-process fixture", () => {
  let cleanup: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await cleanup?.();
    cleanup = undefined;
  });

  async function connect() {
    const http = createMcpHandler(buildServer);
    const sdk = createMcpClient(
      "weather",
      { mcpApps: true },
      { versionNegotiation: { mode: "auto" } }
    );
    const transport = new StreamableHTTPClientTransport(new URL("http://127.0.0.1/mcp"), {
      fetch: asFetch(http)
    });
    await sdk.connect(transport);
    cleanup = async () => {
      await sdk.close().catch(() => {});
      await transport.close().catch(() => {});
      await http.close().catch(() => {});
    };
    const bridge = new McpToolBridge();
    bridge.addClient(inProcessClient("weather", sdk));
    return { bridge, sdk };
  }

  it("keeps app-only tools off the model surface and preserves the result for the view", async () => {
    const { bridge, sdk } = await connect();
    const tools = await bridge.getTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toContain("mcp_weather_show_weather");
    expect(names).not.toContain("mcp_weather_refresh_weather");
    expect(names).not.toContain("mcp_weather_delete_city");
    expect(bridge.listedTool("weather", "refresh_weather")).toBeDefined();

    const show = tools.find((tool) => tool.name === "mcp_weather_show_weather")!;
    const output = await show.execute(JSON.stringify({ city: "Bern" }));
    const { body, channel } = splitDualChannelTrailer(output);
    // Model bytes: the same text a tool without a view produces.
    const plain = splitDualChannelTrailer(
      await formatMcpSdkCallResult(
        await sdk.request({
          method: "tools/call",
          params: { name: "show_weather", arguments: { city: "Bern" } }
        }),
        { serverId: "weather", toolName: "show_weather" }
      )
    );
    expect(body).toBe(plain.body);
    expect(body).toContain("Sunny in Bern");
    expect(channel?.mcpApp).toMatchObject({
      serverId: "weather",
      toolName: "show_weather",
      resourceUri: VIEW_URI,
      result: { structuredContent: { city: "Bern", sky: "sunny" }, _meta: { "weather/ts": 1 } }
    });

    const messages: StoreMessage[] = [
      {
        id: "a1",
        order: 0,
        role: "assistant",
        text: "",
        createdAt: 0,
        toolCalls: [
          {
            id: "call-1",
            type: "function",
            function: { name: "mcp_weather_show_weather", arguments: '{"city":"Bern"}' }
          }
        ]
      },
      {
        id: "t1",
        order: 1,
        role: "tool",
        text: "Sunny in Bern",
        createdAt: 1,
        toolCallId: "call-1",
        presentation: {
          kind: "tool",
          phase: "completed",
          title: "show_weather",
          summary: "show_weather",
          icon: "mcp",
          mcpApp: channel!.mcpApp!
        }
      }
    ];
    let allowed = true;
    const host: McpAppHost = {
      bridge: () => bridge,
      toolPolicy: () => (allowed ? { allowed: true } : { allowed: false, reason: "rule" })
    };

    const view = await resolveMcpAppView({ host, messages, toolCallId: "call-1", theme: "dark" });
    expect(view.success).toBe(true);
    if (!view.success) return;
    expect(view.html).toContain("Weather view");
    expect(view.html).toContain("connect-src https://api.weather.example;");
    expect(view.html).not.toContain("evil.example");
    expect(view.html).toContain('"city":"Bern"');

    const refreshed = await callMcpAppTool({
      host,
      messages,
      toolCallId: "call-1",
      name: "refresh_weather"
    });
    expect(refreshed).toMatchObject({
      success: true,
      result: { content: [{ type: "text", text: "refreshed" }] }
    });

    const destructive = await callMcpAppTool({
      host,
      messages,
      toolCallId: "call-1",
      name: "delete_city"
    });
    expect(destructive).toMatchObject({ success: false, code: "not_permitted" });

    allowed = false;
    const denied = await callMcpAppTool({
      host,
      messages,
      toolCallId: "call-1",
      name: "refresh_weather"
    });
    expect(denied).toMatchObject({ success: false, code: "denied" });

    const unknownStep = await resolveMcpAppView({ host, messages, toolCallId: "nope" });
    expect(unknownStep).toMatchObject({ success: false, code: "not_found" });
  }, 20_000);
});
