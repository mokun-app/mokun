import { describe, expect, it } from "vitest";

import {
  isAppCallableMcpTool,
  isModelVisibleMcpTool,
  mcpToolUiResourceUri,
  MCP_APP_MAX_RESULT_BYTES,
  parseMcpAppChannel,
  preserveMcpAppToolResult
} from "./mcp-app-meta.js";

describe("MCP Apps tool metadata", () => {
  it("reads the bound ui:// resource (nested and legacy keys) and rejects other schemes", () => {
    expect(mcpToolUiResourceUri({ _meta: { ui: { resourceUri: "ui://a/view" } } })).toBe(
      "ui://a/view"
    );
    expect(mcpToolUiResourceUri({ _meta: { "ui/resourceUri": "ui://legacy" } })).toBe(
      "ui://legacy"
    );
    expect(
      mcpToolUiResourceUri({ _meta: { ui: { resourceUri: "https://x.example/" } } })
    ).toBeNull();
    expect(mcpToolUiResourceUri({})).toBeNull();
  });

  it("hides app-only tools from the model; no visibility means both audiences", () => {
    expect(isModelVisibleMcpTool({})).toBe(true);
    expect(isModelVisibleMcpTool({ _meta: { ui: { visibility: ["model", "app"] } } })).toBe(true);
    expect(isModelVisibleMcpTool({ _meta: { ui: { visibility: ["app"] } } })).toBe(false);
    // A malformed declaration keeps the pre-MCP-Apps behavior for the model.
    expect(isModelVisibleMcpTool({ _meta: { ui: { visibility: "app" } } })).toBe(true);
  });

  it("lets a view call only app-visible, read-only, non-destructive tools", () => {
    const readOnly = { annotations: { readOnlyHint: true } };
    expect(isAppCallableMcpTool(readOnly)).toBe(true);
    expect(isAppCallableMcpTool({ annotations: {} })).toBe(false);
    expect(
      isAppCallableMcpTool({ annotations: { readOnlyHint: true, destructiveHint: true } })
    ).toBe(false);
    expect(isAppCallableMcpTool({ ...readOnly, _meta: { ui: { visibility: ["model"] } } })).toBe(
      false
    );
    expect(isAppCallableMcpTool({ ...readOnly, _meta: { ui: { visibility: "bogus" } } })).toBe(
      false
    );
  });

  it("preserves a bounded CallToolResult and drops oversized or malformed ones", () => {
    expect(
      preserveMcpAppToolResult({
        content: [{ type: "text", text: "ok" }],
        structuredContent: { a: 1 },
        _meta: { k: "v" },
        isError: false,
        extra: "dropped"
      })
    ).toEqual({
      content: [{ type: "text", text: "ok" }],
      structuredContent: { a: 1 },
      _meta: { k: "v" }
    });
    expect(preserveMcpAppToolResult({ content: "nope" })).toBeNull();
    expect(preserveMcpAppToolResult({ content: [1] })).toBeNull();
    const huge = "x".repeat(MCP_APP_MAX_RESULT_BYTES);
    expect(preserveMcpAppToolResult({ content: [{ type: "text", text: huge }] })).toBeNull();
  });

  it("narrows an untrusted channel record", () => {
    const result = { content: [{ type: "text", text: "ok" }] };
    expect(
      parseMcpAppChannel({ serverId: "s", toolName: "t", resourceUri: "ui://v", result })
    ).toEqual({
      serverId: "s",
      toolName: "t",
      resourceUri: "ui://v",
      result
    });
    expect(
      parseMcpAppChannel({ serverId: "s", toolName: "t", resourceUri: "file:///x", result })
    ).toBeNull();
    expect(
      parseMcpAppChannel({ serverId: "", toolName: "t", resourceUri: "ui://v", result })
    ).toBeNull();
  });
});
