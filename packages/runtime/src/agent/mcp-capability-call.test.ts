import { describe, expect, it } from "vitest";

import { MCP_CONNECTOR_CATALOG } from "../mcp/connector-catalog.js";
import { resolveMcpCapabilityCall } from "./mcp-capability-call.js";
import {
  mcpSchemaDigest,
  type McpCapabilityState,
  type McpCapabilityTool
} from "../tools/mcp-capability-search.js";
import { MCP_NATIVE_ROUTE_MAX_TOOLS } from "../tools/mcp-tool-policy.js";

const SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    labels: { type: "array", items: { type: "string" } }
  },
  required: ["title"]
};

function liveTools(): McpCapabilityTool[] {
  const tracker: McpCapabilityTool[] = [];
  for (let i = 0; i <= MCP_NATIVE_ROUTE_MAX_TOOLS; i++) {
    const raw = i === 0 ? "create_issue" : `op_${i}`;
    tracker.push({
      name: `mcp_tracker_${raw}`,
      serverId: "tracker",
      description: `[MCP: tracker] ${raw}`,
      parameters: SCHEMA,
      execute: async () => "ok"
    });
  }
  return [
    ...tracker,
    {
      name: "mcp_docs_query_docs",
      serverId: "docs",
      parameters: { type: "object", properties: {} },
      execute: async () => "ok"
    }
  ];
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

describe("resolveMcpCapabilityCall", () => {
  it("admits a small server's tool that is not on the wire, from a chat or a script", () => {
    const named = { name: "docs/query_docs", arguments: {} };
    const admitted = { kind: "admit", resolved: { tool: { name: "mcp_docs_query_docs" } } };
    expect(resolveMcpCapabilityCall(state(), named)).toMatchObject(admitted);
    expect(resolveMcpCapabilityCall(state(), named, { inScript: true })).toMatchObject(admitted);
  });

  it("admits a call-route tool with schema-valid arguments, object or JSON string", () => {
    for (const args of [
      { title: "Bug", labels: ["p1"] },
      '{"title":"Bug","labels":"[\\"p1\\"]"}'
    ]) {
      const verdict = resolveMcpCapabilityCall(state(), {
        name: "tracker/create_issue",
        arguments: args,
        schemaDigest: mcpSchemaDigest(SCHEMA)
      });
      expect(verdict.kind).toBe("admit");
      if (verdict.kind !== "admit") return;
      expect(verdict.resolved.tool.name).toBe("mcp_tracker_create_issue");
      expect(JSON.parse(verdict.argumentsJson)).toEqual({ title: "Bug", labels: ["p1"] });
    }
    // The bridged name is accepted too.
    expect(
      resolveMcpCapabilityCall(state(), {
        name: "mcp_tracker_create_issue",
        arguments: { title: "x" }
      }).kind
    ).toBe("admit");
  });

  it("returns a repair message with the schema on invalid arguments", () => {
    const verdict = resolveMcpCapabilityCall(state(), {
      name: "tracker/create_issue",
      arguments: { labels: ["p1"] }
    });
    expect(verdict.kind).toBe("reject");
    if (verdict.kind !== "reject") return;
    expect(verdict.result).toMatchObject({
      code: "invalid_arguments",
      inputSchema: SCHEMA,
      schemaDigest: mcpSchemaDigest(SCHEMA)
    });
    expect(String((verdict.result.errors as string[])[0])).toContain("title");
  });

  it("tells the model to re-search on schema drift", () => {
    const verdict = resolveMcpCapabilityCall(state(), {
      name: "tracker/create_issue",
      arguments: { title: "Bug" },
      schemaDigest: "0000000000000000"
    });
    expect(verdict).toMatchObject({
      kind: "reject",
      result: { code: "schema_changed", schemaDigest: mcpSchemaDigest(SCHEMA) }
    });
    expect(JSON.stringify(verdict)).toContain("search_mcp_tools");
  });

  it("answers unknown and settings-disabled names with identical bytes", () => {
    const missing = resolveMcpCapabilityCall(state(), { name: "ghost/create_issue" });
    const disabledServer = resolveMcpCapabilityCall(
      state({ disabledServerIds: new Set(["ghost-real"]), tools: [] }),
      { name: "ghost/create_issue" }
    );
    const disabledTool = resolveMcpCapabilityCall(
      state({ disabledToolsByServer: new Map([["tracker", new Set(["create_issue"])]]) }),
      { name: "tracker/create_issue", arguments: { title: "x" } }
    );
    const absent = resolveMcpCapabilityCall(state({ tools: liveTools().slice(1) }), {
      name: "tracker/create_issue",
      arguments: { title: "x" }
    });
    expect(JSON.stringify(disabledTool)).toBe(JSON.stringify(absent));
    expect(JSON.stringify(disabledServer)).toBe(JSON.stringify(missing));
    expect(missing).toMatchObject({ kind: "reject", result: { code: "unknown_tool" } });
    // A disabled connector is not offered for connection either.
    expect(
      resolveMcpCapabilityCall(state({ disabledServerIds: new Set(["linear"]) }), {
        name: "linear"
      })
    ).toMatchObject({ kind: "reject", result: { code: "unknown_tool" } });
  });

  it("admits the off-wire tools of a partly pinned server under their bridged name", () => {
    const pinned = state({
      pinnedServerIds: new Set(["tracker"]),
      wireToolNames: new Set(["mcp_tracker_list_issues"])
    });
    expect(
      resolveMcpCapabilityCall(pinned, { name: "tracker/create_issue", arguments: { title: "x" } })
    ).toMatchObject({
      kind: "admit",
      resolved: { route: "native", tool: { name: "mcp_tracker_create_issue" } },
      argumentsJson: '{"title":"x"}'
    });
  });

  it("asks to connect an unconnected catalog connector, reports needs_auth and unavailable", () => {
    const connect = resolveMcpCapabilityCall(state(), { name: "Linear" });
    expect(connect.kind).toBe("connect");
    if (connect.kind === "connect") expect(connect.connector.name).toBe("linear");
    expect(resolveMcpCapabilityCall(state(), { name: "linear/create_issue" }).kind).toBe("connect");
    expect(
      resolveMcpCapabilityCall(state({ configuredServerIds: new Set(["linear"]) }), {
        name: "linear"
      })
    ).toMatchObject({ kind: "reject", result: { code: "needs_auth" } });
    expect(
      resolveMcpCapabilityCall(state({ unavailableServerIds: new Set(["tracker"]) }), {
        name: "tracker/create_issue",
        arguments: { title: "x" }
      })
    ).toMatchObject({ kind: "reject", result: { code: "unavailable" } });
  });

  it("requires a name", () => {
    expect(resolveMcpCapabilityCall(state(), {})).toMatchObject({
      kind: "reject",
      result: { code: "invalid_arguments" }
    });
  });

  describe("a switched-off chat builtin", () => {
    const deferred: McpCapabilityTool = {
      name: "create_spreadsheet",
      description: "Create an Excel workbook",
      parameters: SCHEMA,
      execute: async () => "ok"
    };
    const withBuiltin = () => state({ deferredBuiltins: [deferred] });

    it("is admitted under its bare name with schema-valid arguments", () => {
      expect(
        resolveMcpCapabilityCall(withBuiltin(), {
          name: "create_spreadsheet",
          arguments: { title: "Budget" }
        })
      ).toMatchObject({
        kind: "admit",
        resolved: { builtin: true, qualifiedName: "create_spreadsheet" },
        argumentsJson: '{"title":"Budget"}'
      });
    });

    it("is refused inside a script", () => {
      expect(
        resolveMcpCapabilityCall(
          withBuiltin(),
          { name: "create_spreadsheet", arguments: { title: "Budget" } },
          { inScript: true }
        )
      ).toMatchObject({ kind: "reject", result: { code: "not_in_script" } });
    });

    it("is unknown when the user did not switch it off", () => {
      expect(
        resolveMcpCapabilityCall(state(), { name: "create_spreadsheet", arguments: {} })
      ).toMatchObject({ kind: "reject", result: { code: "unknown_tool" } });
    });
  });

  it("validates a deferred builtin against the schema search returned", () => {
    const shaped = { type: "object", properties: { path: { type: "string" } }, required: ["path"] };
    const builtin: McpCapabilityTool = {
      name: "edit_document",
      description: "Edit a Word document",
      parameters: shaped,
      execute: async () => "ok"
    };
    const live = state({ deferredBuiltins: [builtin] });
    const digest = mcpSchemaDigest(shaped);
    const ok = resolveMcpCapabilityCall(live, {
      name: "edit_document",
      arguments: { path: "a.docx" },
      schemaDigest: digest
    });
    expect(ok.kind).toBe("admit");
    const stale = resolveMcpCapabilityCall(live, {
      name: "edit_document",
      arguments: { path: "a.docx" },
      schemaDigest: "0000000000000000"
    });
    expect(stale).toMatchObject({ kind: "reject", result: { code: "schema_changed" } });
    const missing = resolveMcpCapabilityCall(live, { name: "edit_document", arguments: {} });
    expect(missing).toMatchObject({ kind: "reject", result: { code: "invalid_arguments" } });
  });

  it("points a call of a tool on the wire at the direct call", () => {
    const verdict = resolveMcpCapabilityCall(
      state({ wireToolNames: new Set(["get_artifact_craft"]) }),
      { name: "get_artifact_craft", arguments: {} }
    );
    expect(verdict).toMatchObject({
      kind: "reject",
      result: { code: "call_directly", name: "get_artifact_craft" }
    });
    expect(JSON.stringify(verdict)).toContain("`get_artifact_craft` directly");
  });
});
