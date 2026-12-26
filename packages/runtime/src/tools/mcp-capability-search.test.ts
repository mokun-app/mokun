import { describe, expect, it } from "vitest";

import { MCP_CONNECTOR_CATALOG } from "../mcp/connector-catalog.js";
import { searchMcpCapabilities, tokenizeCapabilityText } from "./mcp-capability-search.js";
import {
  findCapabilityTool,
  listCapabilityTools,
  mcpSchemaDigest,
  type McpCapabilityState,
  type McpCapabilityTool
} from "./mcp-capability-state.js";
import { MCP_NATIVE_ROUTE_MAX_TOOLS } from "./mcp-tool-policy.js";

const run = async () => "ok";

function tool(
  serverId: string,
  raw: string,
  description: string,
  extra: Partial<McpCapabilityTool> = {}
) {
  return {
    name: `mcp_${serverId}_${raw}`,
    serverId,
    description: `[MCP: ${serverId}] ${description}`,
    parameters: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
    execute: run,
    ...extra
  };
}

/** A large tracker server (call route) plus a small docs server (native route). */
function liveTools(): McpCapabilityTool[] {
  const tracker = [
    tool("tracker", "create_issue", "Create a new issue in a project"),
    tool("tracker", "list_issues", "List issues with filters", { readOnly: true }),
    tool("tracker", "update_issue", "Update an existing issue"),
    tool("tracker", "add_comment", "Add a comment to an issue")
  ];
  for (let i = tracker.length; i <= MCP_NATIVE_ROUTE_MAX_TOOLS; i++) {
    tracker.push(tool("tracker", `misc_${i}`, `Miscellaneous operation ${i}`));
  }
  return [...tracker, tool("docs", "query_docs", "Query library documentation")];
}

function state(overrides: Partial<McpCapabilityState> = {}): McpCapabilityState {
  return {
    tools: liveTools(),
    disabledServerIds: new Set(),
    disabledToolsByServer: new Map(),
    unavailableServerIds: new Set(),
    configuredServerIds: new Set(["tracker", "docs"]),
    pinnedServerIds: new Set(),
    wireToolNames: new Set(),
    connectors: MCP_CONNECTOR_CATALOG,
    ...overrides
  };
}

describe("mcp capability search", () => {
  it("tokenizes identifiers on camelCase, snake_case and kebab-case without stemming", () => {
    expect(tokenizeCapabilityText("createIssue list_issues get-Linear")).toEqual([
      "create",
      "issue",
      "list",
      "issues",
      "get",
      "linear"
    ]);
  });

  it("tokenizes text of any script into folded words", () => {
    expect(tokenizeCapabilityText("Запрос Данных")).toEqual(["запрос", "данных"]);
    expect(tokenizeCapabilityText("数据库查询").length).toBeGreaterThan(0);
    expect(tokenizeCapabilityText("بحث المستندات")).toEqual(["بحث", "المستندات"]);
    expect(tokenizeCapabilityText("Café")).toEqual(["cafe"]);
  });

  it("routes a large server through call and a small one natively", () => {
    const routes = new Map(
      listCapabilityTools(state()).map((entry) => [entry.serverId, entry.route])
    );
    expect(routes.get("tracker")).toBe("call");
    expect(routes.get("docs")).toBe("native");
    const pinned = listCapabilityTools(state({ pinnedServerIds: new Set(["tracker"]) }));
    expect(pinned.find((entry) => entry.serverId === "tracker")?.route).toBe("native");
  });

  it("ranks deterministically and returns callable shape", () => {
    const first = searchMcpCapabilities(state(), "create issue");
    const second = searchMcpCapabilities(state(), "create issue");
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first[0]).toMatchObject({
      name: "tracker/create_issue",
      kind: "tool",
      status: "ready",
      route: "call",
      schemaDigest: mcpSchemaDigest(liveTools()[0]!.parameters)
    });
    expect(first[0]!.inputSchema).toEqual(liveTools()[0]!.parameters);
    expect(first[0]!.hint).toContain("call_mcp_tool");
    expect(first.find((match) => match.name === "tracker/list_issues")?.readOnly).toBe(true);
  });

  it("digests canonical schemas independent of key order", () => {
    expect(mcpSchemaDigest({ a: 1, b: { c: 2, d: 3 } })).toBe(
      mcpSchemaDigest({ b: { d: 3, c: 2 }, a: 1 })
    );
    expect(mcpSchemaDigest({ a: 1 })).not.toBe(mcpSchemaDigest({ a: 2 }));
    expect(mcpSchemaDigest(undefined)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("points a native-route match at call_mcp_tool or the loaded tool", () => {
    const [match] = searchMcpCapabilities(state(), "query docs");
    expect(match).toMatchObject({ name: "docs/query_docs", route: "native" });
    expect(match!.hint).toContain('call_mcp_tool with name "docs/query_docs"');
    expect(match!.hint).not.toContain("enable_mcp_server");
    const [loaded] = searchMcpCapabilities(
      state({ wireToolNames: new Set(["mcp_docs_query_docs"]) }),
      "query docs"
    );
    expect(loaded!.hint).toContain("`mcp_docs_query_docs` directly");
  });

  it("treats settings-disabled servers and tools as absent", () => {
    const disabledServer = state({ disabledServerIds: new Set(["tracker"]) });
    expect(
      searchMcpCapabilities(disabledServer, "create issue").map((m) => m.server)
    ).not.toContain("tracker");
    expect(findCapabilityTool(disabledServer, "tracker/create_issue")).toBeUndefined();
    const disabledTool = state({
      disabledToolsByServer: new Map([["tracker", new Set(["create_issue"])]])
    });
    expect(searchMcpCapabilities(disabledTool, "create issue").map((m) => m.name)).not.toContain(
      "tracker/create_issue"
    );
  });

  it("lists unconnected catalog connectors as needs_connection", () => {
    const matches = searchMcpCapabilities(state(), "linear issues");
    const linear = matches.find((match) => match.name === "linear");
    expect(linear).toMatchObject({ kind: "connector", status: "needs_connection" });
    expect(linear!.hint).toContain('call_mcp_tool with name "linear"');
    // With no MCP configured at all, discovery still finds it.
    const empty = searchMcpCapabilities(
      state({ tools: [], configuredServerIds: new Set() }),
      "notion"
    );
    expect(empty[0]).toMatchObject({ name: "notion", status: "needs_connection" });
  });

  it("reports a configured but unsigned connector as needs_auth and hides connected ones", () => {
    const pending = searchMcpCapabilities(
      state({ configuredServerIds: new Set(["linear"]) }),
      "linear"
    );
    expect(pending[0]).toMatchObject({ name: "linear", status: "needs_auth" });
    const connected = searchMcpCapabilities(
      state({
        tools: [...liveTools(), tool("linear", "create_issue", "Create a Linear issue")],
        configuredServerIds: new Set(["linear"])
      }),
      "linear"
    );
    expect(connected.some((match) => match.kind === "connector" && match.name === "linear")).toBe(
      false
    );
    expect(connected[0]).toMatchObject({ name: "linear/create_issue", status: "ready" });
  });

  it("caps the result count and drops non-matching queries", () => {
    expect(searchMcpCapabilities(state(), "issue", 2)).toHaveLength(2);
    expect(searchMcpCapabilities(state(), "zzzz-qqqq")).toEqual([]);
    expect(searchMcpCapabilities(state(), "   ")).toEqual([]);
  });

  it("digests a deferred builtin over the inputSchema it returns", () => {
    const parameters = { type: "object", properties: { path: { type: "string" } } };
    const builtin: McpCapabilityTool = {
      name: "edit_document",
      description: "Edit a Word document",
      parameters,
      execute: run
    };
    const [match] = searchMcpCapabilities(
      state({ deferredBuiltins: [builtin] }),
      "edit document",
      3
    );
    expect(match?.inputSchema).toEqual(parameters);
    expect(match?.schemaDigest).toBe(mcpSchemaDigest(match?.inputSchema));
  });

  it("returns the inputSchema of the best callable match only", () => {
    const [best, ...rest] = searchMcpCapabilities(state(), "issue").filter(
      (match) => match.kind === "tool"
    );
    expect(rest.length).toBeGreaterThan(0);
    expect(best!.inputSchema).toBeDefined();
    expect(best!.schemaDigest).toBeDefined();
    for (const match of rest) {
      expect(match.inputSchema).toBeUndefined();
      expect(match.schemaDigest).toBeUndefined();
      expect(match.hint).toContain(`query "${match.name}"`);
    }
    // The named follow-up search ranks that tool first, schema included.
    const [named] = searchMcpCapabilities(state(), rest[0]!.name);
    expect(named!.name).toBe(rest[0]!.name);
    expect(named!.inputSchema).toBeDefined();
  });

  it("returns no inputSchema for a tool that is already on the wire", () => {
    const [loaded] = searchMcpCapabilities(
      state({ wireToolNames: new Set(["mcp_docs_query_docs"]) }),
      "query docs"
    );
    expect(loaded!.inputSchema).toBeUndefined();
    expect(loaded!.hint).toContain("`mcp_docs_query_docs` directly");
  });
});
