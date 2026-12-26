import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { buildFrozenWireToolSpecs } from "../../tools/wire-tool-specs.js";
import { mcpSchemaDigest } from "../../tools/mcp-capability-search.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { AgentController } from "../controller/agent-controller.js";
import type { AgentControllerDeps } from "../controller/agent-controller-deps.js";
import { AgentStore } from "../store/agent-store.js";
import { MCP_NATIVE_ROUTE_MAX_TOOLS } from "../../tools/mcp-tool-policy.js";
import {
  MCP_CONNECT_APPROVE_OPTION,
  MCP_CONNECT_DENY_OPTION,
  admitMcpCapabilityCall,
  type McpCapabilityStateHost
} from "./mcp-capability-tools.js";

let workspaceRoot: string;

beforeEach(() => {
  workspaceRoot = makeTempDirSync("mokun-mcp-capability-");
});

/** One large server (call route) + one small server (native route). */
function mcpTools(): NonNullable<AgentControllerDeps["mcpTools"]> {
  const tools: NonNullable<AgentControllerDeps["mcpTools"]> = [];
  for (let i = 0; i <= MCP_NATIVE_ROUTE_MAX_TOOLS; i++) {
    const raw = i === 0 ? "create_issue" : `op_${i}`;
    tools.push({
      name: `mcp_tracker_${raw}`,
      serverId: "tracker",
      description: `[MCP: tracker] ${i === 0 ? "Create an issue" : `Operation ${i}`}`,
      parameters: { type: "object", properties: { title: { type: "string" } } },
      execute: async () => "ok"
    });
  }
  tools.push({
    name: "mcp_docs_query_docs",
    serverId: "docs",
    description: "[MCP: docs] Query docs",
    parameters: { type: "object", properties: {} },
    execute: async () => "ok"
  });
  return tools;
}

const rawCard = (name: string) => {
  const tool = BUILTIN_TOOLS.find((entry) => entry.function.name === name);
  if (!tool) throw new Error(`no builtin ${name}`);
  return tool.function;
};

/** The card a tool carries on the chat wire when the whole builtin pool is offered. */
const wireCard = (name: string) =>
  buildFrozenWireToolSpecs([...BUILTIN_TOOLS], { intentTracing: false, chatSurface: true }).find(
    (entry) => entry.function.name === name
  )!.function;

function controller(
  overrides: Partial<AgentControllerDeps> = {},
  summary = "[MOKUN_CHAT_MODE]\nchat project"
): AgentController {
  const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
  return new AgentController(store, {
    gateway: {} as never,
    selectionStore: {} as never,
    workspaceRoot,
    getWorkspaceSummary: () => summary,
    docsyncManager: {} as never,
    executeBuiltinTool: async () => "",
    mcpTools: mcpTools(),
    pinnedMcpToolNames: [],
    mcpConfiguredServerNames: ["tracker", "docs"],
    ...overrides
  });
}

async function offeredTools(target: AgentController): Promise<string[]> {
  await (target as unknown as { prepareTools(query: string): Promise<unknown> }).prepareTools("hi");
  return target.getToolDiagnostics().visibleToolNames;
}

describe("search_mcp_tools / call_mcp_tool host", () => {
  it("offers the pair on chat with no MCP configured", async () => {
    const plain = await offeredTools(controller({ mcpTools: [], mcpConfiguredServerNames: [] }));
    expect(plain).toEqual(expect.arrayContaining(["search_mcp_tools", "call_mcp_tool"]));
    expect(plain).not.toContain("enable_mcp_server");
    const code = await offeredTools(controller({}, "root: /tmp/x\nproject: code"));
    expect(code).toEqual(expect.arrayContaining(["search_mcp_tools", "call_mcp_tool"]));
  });

  it("routes a large server to search and keeps its schemas off the wire", async () => {
    const target = controller();
    await offeredTools(target);
    const search = JSON.parse(await target.searchMcpTools({ query: "create issue" })) as {
      matches: Array<{ name: string; route?: string }>;
    };
    expect(search.matches[0]).toMatchObject({ name: "tracker/create_issue", route: "call" });
    const enabled = JSON.parse(await target.enableMcpServerForTask("tracker")) as Record<
      string,
      unknown
    >;
    expect(enabled).toMatchObject({ success: false, code: "use_search" });
    expect(String(enabled.hint)).toContain("search_mcp_tools");
    expect(await offeredTools(target)).not.toContain("mcp_tracker_create_issue");
    const catalog = target.getToolDiagnostics().mcpServerCatalog;
    expect(catalog.find((entry) => entry.serverId === "tracker")?.route).toBe("call");
    expect(catalog.find((entry) => entry.serverId === "docs")?.route).toBe("native");
  });

  it("asks before connecting a catalog connector and connects only on approval", async () => {
    const connect = vi.fn(async () => undefined);
    const approve = controller({
      connectMcpConnector: connect,
      parkUserInput: async (request) => {
        expect(request.steps[0]).toMatchObject({ kind: "choice", allowFreeform: false });
        expect(request.steps[0]!.question).toContain("Connect Linear?");
        return {
          answers: [
            { stepId: "mcp-connect", answer: "Connect", optionId: MCP_CONNECT_APPROVE_OPTION.id }
          ]
        };
      }
    });
    const approved = JSON.parse(await approve.callMcpTool({ name: "linear" })) as Record<
      string,
      unknown
    >;
    expect(approved).toMatchObject({ success: true, code: "connecting", name: "linear" });
    expect(connect).toHaveBeenCalledTimes(1);
    expect(connect.mock.calls[0]).toEqual([expect.objectContaining({ name: "linear" })]);

    const declinedConnect = vi.fn(async () => undefined);
    const decline = controller({
      connectMcpConnector: declinedConnect,
      parkUserInput: async () => ({
        answers: [
          { stepId: "mcp-connect", answer: "Not now", optionId: MCP_CONNECT_DENY_OPTION.id }
        ]
      })
    });
    expect(JSON.parse(await decline.callMcpTool({ name: "linear" }))).toMatchObject({
      code: "connection_declined"
    });
    // Same consent path through enable_mcp_server; a cancelled ask grants nothing.
    const cancelled = controller({
      connectMcpConnector: declinedConnect,
      parkUserInput: async () => null
    });
    expect(JSON.parse(await cancelled.enableMcpServerForTask("linear"))).toMatchObject({
      code: "connection_declined"
    });
    expect(declinedConnect).not.toHaveBeenCalled();

    const noChannel = controller();
    expect(JSON.parse(await noChannel.callMcpTool({ name: "linear" }))).toMatchObject({
      code: "needs_connection"
    });
  });

  it("never executes an admissible call in the handler", async () => {
    const result = JSON.parse(
      await controller().callMcpTool({ name: "tracker/create_issue", arguments: { title: "x" } })
    ) as Record<string, unknown>;
    expect(result).toMatchObject({ success: false, code: "unavailable" });
  });

  it("admits a small server's tool on a fresh chat without loading the server first", async () => {
    const target = controller();
    const wire = await offeredTools(target);
    expect(wire).not.toContain("mcp_docs_query_docs");
    const host = (
      target as unknown as { sendComposerHost(): McpCapabilityStateHost }
    ).sendComposerHost();
    const admission = admitMcpCapabilityCall(host, {
      id: "call_docs",
      type: "function",
      function: { name: "call_mcp_tool", arguments: '{"name":"docs/query_docs","arguments":{}}' }
    });
    expect(admission?.call).toMatchObject({
      id: "call_docs",
      function: { name: "mcp_docs_query_docs", arguments: "{}" }
    });
    expect(host.getTaskEnabledMcpServers().has("docs")).toBe(false);
  });

  describe("configured servers that failed to connect", () => {
    const notesTool: NonNullable<AgentControllerDeps["mcpTools"]> = [
      {
        name: "mcp_notes-demo_add_note",
        serverId: "notes-demo",
        description: "[MCP: notes-demo] Add a note",
        parameters: { type: "object", properties: {} },
        execute: async () => "ok"
      }
    ];
    const search = async (overrides: Partial<AgentControllerDeps>) =>
      JSON.parse(
        await controller({
          mcpTools: notesTool,
          mcpConfiguredServerNames: ["notes-demo", "weather-demo"],
          ...overrides
        }).searchMcpTools({ query: "add note" })
      ) as Record<string, unknown>;

    it("lists the failed server once with its redacted error", async () => {
      const result = await search({
        getMcpUnavailableServers: () => ["weather-demo"],
        getMcpServerFailures: () => [
          { server: "weather-demo", error: "spawn weather-demo-bin ENOENT" },
          { server: "weather-demo", error: "spawn weather-demo-bin ENOENT" },
          { server: "notes-demo", error: "ignored: it has live tools" }
        ]
      });
      expect(result.unavailableServers).toEqual([
        { server: "weather-demo", status: "unavailable", error: "spawn weather-demo-bin ENOENT" }
      ]);
      expect(String(result.unavailableHint)).toContain("Connectors page in the sidebar");
    });

    it("leaves the result unchanged when nothing failed", async () => {
      const result = await search({ getMcpServerFailures: () => [] });
      expect(result).not.toHaveProperty("unavailableServers");
      expect(result).not.toHaveProperty("unavailableHint");
    });

    it("skips disabled and unconfigured servers", async () => {
      const result = await search({
        mcpDisabledServerNames: ["weather-demo"],
        getMcpServerFailures: () => [
          { server: "weather-demo", error: "boom" },
          { server: "stray-demo", error: "boom" }
        ]
      });
      expect(result).not.toHaveProperty("unavailableServers");
    });
  });
});

describe("chat tools the default pool defers", () => {
  it("finds an Office renderer, admits it through call_mcp_tool and never grows the wire", async () => {
    const executed: string[] = [];
    const target = controller({
      getChatToolOverrides: () => ({}),
      executeBuiltinTool: async (call) => {
        executed.push(call.function.name);
        return "deck written";
      }
    });
    const wire = await offeredTools(target);
    expect(wire).not.toContain("create_presentation");
    const search = JSON.parse(await target.searchMcpTools({ query: "create a PowerPoint" })) as {
      matches: Array<{ name: string; route: string }>;
    };
    expect(search.matches[0]).toMatchObject({ name: "create_presentation", route: "call" });
    type Host = { sendComposerHost(): McpCapabilityStateHost };
    const admission = admitMcpCapabilityCall((target as unknown as Host).sendComposerHost(), {
      id: "call_1",
      type: "function",
      function: {
        name: "call_mcp_tool",
        arguments: JSON.stringify({ name: "create_presentation", arguments: {} })
      }
    });
    await admission?.tool.execute(admission.call.function.arguments);
    expect(executed).toEqual(["create_presentation"]);
    expect(await offeredTools(target)).toEqual(wire);
  });
});

describe("chat tools the user switched off", () => {
  type AdmissionTarget = { sendComposerHost(): McpCapabilityStateHost };
  const admit = (target: AgentController, name: string, args: string) =>
    admitMcpCapabilityCall((target as unknown as AdmissionTarget).sendComposerHost(), {
      id: "call_1",
      type: "function",
      function: { name, arguments: args }
    });

  function switchedOff(executed: string[]): AgentController {
    return controller({
      getChatToolOverrides: () => ({
        switchedOff: ["create_presentation", "web_fetch", "web_search", "call_mcp_tool"]
      }),
      executeBuiltinTool: async (call) => {
        executed.push(call.function.name);
        return "deck written";
      }
    });
  }

  it("keeps a switched-off tool off the wire but never the Integrations door", async () => {
    const offered = await offeredTools(switchedOff([]));
    expect(offered).not.toContain("create_presentation");
    expect(offered).toEqual(expect.arrayContaining(["search_mcp_tools", "call_mcp_tool"]));
  });

  it("names the switched-off tools on search_mcp_tools, latched for the session", async () => {
    type Prepared = { routerTools: Array<{ name: string; description?: string }> };
    const prepare = async (target: AgentController) =>
      (
        await (
          target as unknown as { prepareTools(query: string): Promise<Prepared> }
        ).prepareTools("hi")
      ).routerTools.find((tool) => tool.name === "search_mcp_tools")?.description ?? "";
    const target = switchedOff([]);
    const first = await prepare(target);
    expect(first).toContain("`create_presentation` (");
    expect(first).toMatch(/`web_search` \([^)]+\);/);
    expect(await prepare(target)).toBe(first);
    expect(await prepare(controller())).not.toContain("kept off the tool list");
  });

  it("finds it under its bare name with its own schema", async () => {
    const target = switchedOff([]);
    await offeredTools(target);
    const search = JSON.parse(await target.searchMcpTools({ query: "presentation slides" })) as {
      matches: Array<Record<string, unknown>>;
    };
    expect(search.matches[0]).toMatchObject({
      name: "create_presentation",
      server: "mokun",
      route: "call"
    });
    expect(search.matches[0]?.inputSchema).toBeDefined();
    // The card is the one the wire would carry: compacted, never the raw description.
    const wire = wireCard("create_presentation");
    expect(search.matches[0]?.description).toBe(wire.description);
    expect(String(wire.description).length).toBeLessThan(
      String(rawCard("create_presentation").description).length
    );
  });

  it("returns the compacted wire description of every switched-off builtin, overlays included", async () => {
    const target = controller({
      getChatToolOverrides: () => ({
        switchedOff: ["run_analysis", "create_presentation", "web_fetch"]
      })
    });
    await offeredTools(target);
    const search = async (query: string, name: string) =>
      (
        JSON.parse(await target.searchMcpTools({ query })) as {
          matches: Array<{ name: string; description?: string }>;
        }
      ).matches.find((match) => match.name === name);
    for (const [query, name] of [
      ["analyze csv python pandas", "run_analysis"],
      ["presentation slides", "create_presentation"],
      ["fetch web page", "web_fetch"]
    ] as const) {
      const found = await search(query, name);
      expect(found?.description, name).toBe(wireCard(name).description);
      expect(String(found?.description).length, name).toBeLessThan(
        String(rawCard(name).description).length
      );
    }
    expect(
      String((await search("analyze csv python pandas", "run_analysis"))?.description).length
    ).toBeLessThan(1500);
    expect(
      String((await search("presentation slides", "create_presentation"))?.description).length
    ).toBeLessThan(600);
    // An overlay that depends on another offered tool reads the reachable set.
    expect((await search("fetch web page", "web_fetch"))?.description).toContain("workspace_read");
  });

  it("runs it through call_mcp_tool as itself and never puts it on the wire", async () => {
    const executed: string[] = [];
    const target = switchedOff(executed);
    await offeredTools(target);
    const args = JSON.stringify({
      name: "web_fetch",
      arguments: { url: "https://example.com/menu" }
    });
    const admission = admit(target, "call_mcp_tool", args);
    expect(admission?.call).toMatchObject({
      id: "call_1",
      function: { name: "web_fetch", arguments: '{"url":"https://example.com/menu"}' }
    });
    await admission?.tool.execute(admission.call.function.arguments);
    expect(executed).toEqual(["web_fetch"]);
    const wire = await offeredTools(target);
    expect(wire).not.toContain("web_fetch");
    expect(admit(target, "call_mcp_tool", args)?.call.function.name).toBe("web_fetch");
    expect(admit(target, "web_fetch", "{}")?.call.function.name).toBe("web_fetch");
    const search = JSON.parse(await target.searchMcpTools({ query: "fetch web page" })) as {
      matches: Array<{ name: string; hint: string }>;
    };
    expect(search.matches.find((match) => match.name === "web_fetch")?.hint).toContain(
      "call_mcp_tool"
    );
  });

  it("serves byte-identical tool blocks over five turns of search, call and direct call", async () => {
    const executed: string[] = [];
    const target = switchedOff(executed);
    const block = async () =>
      JSON.stringify(
        (
          await (
            target as unknown as {
              prepareTools(query: string): Promise<{ routerTools: unknown[] }>;
            }
          ).prepareTools("hi")
        ).routerTools
      );
    const blocks = [await block()];
    await target.searchMcpTools({ query: "fetch web page" });
    blocks.push(await block());
    const viaCall = admit(
      target,
      "call_mcp_tool",
      JSON.stringify({ name: "web_fetch", arguments: { url: "https://example.com/a" } })
    );
    await viaCall?.tool.execute(viaCall.call.function.arguments);
    blocks.push(await block());
    const direct = admit(target, "web_fetch", '{"url":"https://example.com/b"}');
    await direct?.tool.execute(direct.call.function.arguments);
    blocks.push(await block());
    const deck = admit(target, "call_mcp_tool", JSON.stringify({ name: "create_presentation" }));
    await deck?.tool.execute(deck.call.function.arguments);
    blocks.push(await block());
    expect(executed).toEqual(["web_fetch", "web_fetch", "create_presentation"]);
    expect(new Set(blocks).size).toBe(1);
  });

  it("returns the wire-rendered schema, digests it, and admits what that schema produces", async () => {
    const wireParameters = (name: string) => {
      const raw = BUILTIN_TOOLS.find((tool) => tool.function.name === name)!;
      const [wire] = buildFrozenWireToolSpecs([raw], { intentTracing: false, chatSurface: true });
      return { raw: raw.function.parameters, wire: wire!.function.parameters };
    };
    const target = controller({
      getChatToolOverrides: () => ({
        switchedOff: ["create_presentation", "edit_document", "workspace_browser_verify"]
      })
    });
    await offeredTools(target);
    const calls: Record<string, Record<string, unknown>> = {
      create_presentation: { mode: "create", title: "Q3", slides: [{ title: "Intro" }] },
      edit_document: { path: "report.docx", ops: [{ op: "replace_text", find: "a", text: "b" }] },
      workspace_browser_verify: { mode: "verify", html_path: "index.html" }
    };
    for (const [name, args] of Object.entries(calls)) {
      const { raw, wire } = wireParameters(name);
      const search = JSON.parse(await target.searchMcpTools({ query: name })) as {
        matches: Array<{ name: string; inputSchema: unknown; schemaDigest: string }>;
      };
      const match = search.matches.find((entry) => entry.name === name)!;
      expect(match.inputSchema).toEqual(wire);
      expect(match.schemaDigest).toBe(mcpSchemaDigest(wire));
      const rawBytes = JSON.stringify(raw).length;
      const wireBytes = JSON.stringify(wire).length;
      expect(wireBytes).toBeLessThanOrEqual(rawBytes);
      if (name !== "edit_document") expect(wireBytes).toBeLessThan(rawBytes * 0.7);
      const admission = admit(
        target,
        "call_mcp_tool",
        JSON.stringify({ name, arguments: args, schemaDigest: match.schemaDigest })
      );
      expect(admission?.call.function.name).toBe(name);
    }
  });

  it("admits a call naming it directly, read-only as the effects plane declares", async () => {
    const target = switchedOff([]);
    await offeredTools(target);
    const deck = admit(target, "create_presentation", "{}");
    expect(deck?.call.function.name).toBe("create_presentation");
    expect(deck?.tool.readOnly).toBe(false);
    expect(admit(target, "web_search", "{}")?.tool.readOnly).toBe(true);
  });

  it("admits nothing directly that is on the wire or not switched off", async () => {
    const target = switchedOff([]);
    await offeredTools(target);
    expect(admit(target, "workspace_read", "{}")).toBeUndefined();
    expect(admit(target, "no_such_tool", "{}")).toBeUndefined();
  });
});
