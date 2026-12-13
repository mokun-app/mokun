/**
 * What the bridge puts on the wire: provider-legal, unique function names, and
 * the replay rule it hands the client for each tool.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { McpToolBridge } from "./mcp-tool-bridge.js";
import type { HttpMcpClient } from "./mcp-client.js";
import { parseMcpServerId, setLiveMcpServerIds } from "../tools/mcp-tool-policy.js";

interface ListedTool {
  name: string;
  inputSchema: { type: "object" };
  annotations?: Record<string, boolean>;
}

function fakeClient(
  id: string,
  tools: ListedTool[],
  options: { capabilities?: Record<string, unknown>; callTool?: ReturnType<typeof vi.fn> } = {}
): HttpMcpClient {
  return {
    id,
    readOnly: false,
    deadlineMs: () => 30_000,
    sdkClient: { getServerCapabilities: () => options.capabilities ?? {} },
    listTools: async () => tools,
    callTool: options.callTool ?? vi.fn(async () => "ok"),
    disconnect: async () => undefined
  } as unknown as HttpMcpClient;
}

const tool = (name: string, annotations?: Record<string, boolean>): ListedTool => ({
  name,
  inputSchema: { type: "object" },
  ...(annotations ? { annotations } : {})
});

describe("McpToolBridge function names", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    setLiveMcpServerIds([]);
  });

  it("emits only provider-legal names and keeps the real server id on the tool", async () => {
    const bridge = new McpToolBridge();
    bridge.addClient(fakeClient("Team Wiki", [tool("page.get"), tool("page_list")]));

    const tools = await bridge.getTools();

    expect(tools.map((t) => t.name)).toEqual(["mcp_Team_Wiki_page_get", "mcp_Team_Wiki_page_list"]);
    expect(tools.every((t) => /^[A-Za-z0-9_-]+$/.test(t.name))).toBe(true);
    expect(tools.every((t) => t.serverId === "Team Wiki")).toBe(true);
    expect(parseMcpServerId("mcp_Team_Wiki_page_get")).toBe("Team Wiki");
  });

  it("drops the later tool when two bridge to the same name", async () => {
    const bridge = new McpToolBridge();
    bridge.addClient(fakeClient("a", [tool("b_c")]));
    bridge.addClient(fakeClient("a_b", [tool("c"), tool("d")]));

    const tools = await bridge.getTools();

    expect(tools.map((t) => `${t.serverId}:${t.name}`)).toEqual(["a:mcp_a_b_c", "a_b:mcp_a_b_d"]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("already bridged"));
  });

  it("lets a server's real read_resource tool win over the synthetic one", async () => {
    const bridge = new McpToolBridge();
    bridge.addClient(
      fakeClient("docs", [tool("read_resource")], { capabilities: { resources: {} } })
    );

    const tools = await bridge.getTools();
    const readers = tools.filter((t) => t.name === "mcp_docs_read_resource");

    expect(readers).toHaveLength(1);
    expect(readers[0]?.description).not.toContain("Read one resource by its URI");
    expect(tools.map((t) => t.name)).toContain("mcp_docs_list_resources");
  });

  it("lists a single server for a list-changed refresh and reports an unlistable one as null", async () => {
    const bridge = new McpToolBridge();
    bridge.addClient(fakeClient("a", [tool("one")]));
    bridge.addClient(fakeClient("b", [tool("two")]));

    const fresh = await bridge.getServerTools("b", ["mcp_b_two"]);
    expect(fresh).toEqual([]);
    expect((await bridge.getServerTools("b"))?.map((t) => t.name)).toEqual(["mcp_b_two"]);
    expect(await bridge.getServerTools("missing")).toBeNull();
  });
});

describe("McpToolBridge replay rule", () => {
  afterEach(() => setLiveMcpServerIds([]));

  it("marks read-only and idempotent tools replay-safe, others not", async () => {
    const callTool = vi.fn(async (..._args: unknown[]) => "ok");
    const bridge = new McpToolBridge();
    bridge.addClient(
      fakeClient(
        "tracker",
        [
          tool("get_issue", { readOnlyHint: true }),
          tool("set_label", { idempotentHint: true }),
          tool("create_issue")
        ],
        { callTool }
      )
    );

    for (const bridged of await bridge.getTools()) await bridged.execute("{}");

    const replaySafeByTool = new Map(
      callTool.mock.calls.map((call) => [call[0], (call[4] as { replaySafe: boolean }).replaySafe])
    );
    expect(Object.fromEntries(replaySafeByTool)).toEqual({
      get_issue: true,
      set_label: true,
      create_issue: false
    });
  });
});
