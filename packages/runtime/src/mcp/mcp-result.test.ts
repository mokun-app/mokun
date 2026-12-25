import { describe, expect, it } from "vitest";

import { formatMcpCircuitOpenError, formatMcpToolResult } from "./mcp-result.js";
import { unwrapMcpContentEnvelope } from "../utils/mcp-content-envelope.js";
import { splitDualChannelTrailer } from "../agent/airlock/dual-channel.js";

describe("unwrapMcpContentEnvelope", () => {
  it("passes through plain text and non-envelope JSON", () => {
    expect(unwrapMcpContentEnvelope("hello")).toBe("hello");
    expect(unwrapMcpContentEnvelope('{"issues":[{"key":"A-1"}]}')).toBe(
      '{"issues":[{"key":"A-1"}]}'
    );
    expect(unwrapMcpContentEnvelope('{"content":[{"title":"post"}]}')).toBe(
      '{"content":[{"title":"post"}]}'
    );
  });

  it("unwraps a stringified CallToolResult to the inner text payload", () => {
    const payload = JSON.stringify({
      issues: [{ key: "ATLASTEMP-420", fields: { summary: "Update status page" } }]
    });
    const envelope = JSON.stringify({
      content: [{ type: "text", text: payload }]
    });
    expect(unwrapMcpContentEnvelope(envelope)).toBe(payload);
  });

  it("unwraps nested envelopes", () => {
    const payload = '{"ok":true}';
    const nested = JSON.stringify({
      content: [
        {
          type: "text",
          text: JSON.stringify({ content: [{ type: "text", text: payload }] })
        }
      ]
    });
    expect(unwrapMcpContentEnvelope(nested)).toBe(payload);
  });

  it("joins multiple text blocks", () => {
    const envelope = JSON.stringify({
      content: [
        { type: "text", text: "part-a" },
        { type: "image", mimeType: "image/png", data: "AAAA" },
        { type: "text", text: "part-b" }
      ]
    });
    expect(unwrapMcpContentEnvelope(envelope)).toBe("part-a\npart-b");
  });
});

describe("formatMcpToolResult", () => {
  it("passes through successful content", () => {
    expect(
      formatMcpToolResult({
        content: [{ type: "text", text: "ok" }],
        serverId: "workflow",
        toolName: "search"
      })
    ).toBe("ok");
  });

  it("unwraps a text block that is itself a CallToolResult envelope", () => {
    const payload = '{"issues":[{"key":"A-1"}]}';
    const out = formatMcpToolResult({
      content: [
        {
          type: "text",
          text: JSON.stringify({ content: [{ type: "text", text: payload }] })
        }
      ],
      serverId: "workoflow",
      toolName: "search"
    });
    expect(out).toBe(payload);
  });

  it("honors isError with a structured failure", () => {
    const out = formatMcpToolResult({
      content: [{ type: "text", text: "page not found" }],
      isError: true,
      serverId: "workflow",
      toolName: "get_page"
    });
    const parsed = JSON.parse(out) as { success: boolean; code: string; error: string };
    expect(parsed.success).toBe(false);
    expect(parsed.code).toBe("mcp_tool_error");
    expect(parsed.error).toContain("page not found");
  });

  it("never calls an unsaved image a screenshot and keeps its bytes out of the text", () => {
    const out = formatMcpToolResult({
      content: [{ type: "image", mimeType: "image/png", data: "AAAA".repeat(100) }]
    });
    expect(out).toBe("[Image received: image/png; it was not saved.]");
  });

  it("reads an embedded resource through its nested record", () => {
    const out = formatMcpToolResult({
      content: [
        { type: "resource", resource: { uri: "mem://note", mimeType: "text/plain", text: "hi" } },
        { type: "resource", resource: { uri: "mem://bin", mimeType: "audio/wav", blob: "AAAA" } }
      ]
    });
    expect(out).toBe(
      "[Resource: mem://note]\nhi\n[Resource: mem://bin] (audio/wav content, not shown)"
    );
  });

  it("formats circuit-open errors", () => {
    const out = JSON.parse(formatMcpCircuitOpenError("workflow", "mcp_workflow_search")) as {
      code: string;
    };
    expect(out.code).toBe("mcp_server_down");
  });
});

describe("formatMcpToolResult structuredContent", () => {
  it("attaches valid structuredContent as a dual-channel JSON model attachment", () => {
    const out = formatMcpToolResult({
      content: [{ type: "text", text: "ok" }],
      structuredContent: { id: "ISSUE-1" },
      outputSchema: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"]
      },
      serverId: "linear",
      toolName: "get_issue"
    });
    expect(out).toContain("ok");
    expect(out).not.toContain("failed validation");
    const { body, channel } = splitDualChannelTrailer(out);
    expect(body).toBe("ok");
    expect(channel?.modelAttachments).toEqual([
      { mediaType: "application/json", text: '{"id":"ISSUE-1"}' }
    ]);
  });

  it("observes outputSchema misses without failing the tool", () => {
    const out = formatMcpToolResult({
      content: [{ type: "text", text: "ok" }],
      structuredContent: { id: 1 },
      outputSchema: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"]
      }
    });
    expect(out).toContain("[outputSchema observe]");
    expect(out).toContain("ok");
    const { channel } = splitDualChannelTrailer(out);
    expect(channel?.modelAttachments?.[0]?.text).toBe('{"id":1}');
  });

  it("does not attach structuredContent on isError", () => {
    const out = formatMcpToolResult({
      content: [{ type: "text", text: "boom" }],
      isError: true,
      structuredContent: { id: "x" },
      serverId: "linear",
      toolName: "get_issue"
    });
    expect(out).not.toContain("mokun-channel");
    expect(JSON.parse(out).code).toBe("mcp_tool_error");
  });
});

describe("formatMcpToolResult — linked resources as sources", () => {
  it("carries http(s) resource_link and embedded resource URIs on the dual channel", () => {
    const text = formatMcpToolResult({
      content: [
        { type: "text", text: "Two hits" },
        { type: "resource_link", uri: "https://docs.example/a", name: "a", title: "Guide A" },
        { type: "resource_link", uri: "file:///etc/hosts", name: "hosts" },
        { type: "resource", resource: { uri: "https://docs.example/b", name: "b", text: "body" } }
      ]
    });
    const { body, channel } = splitDualChannelTrailer(text);
    expect(channel?.sources).toEqual([
      { url: "https://docs.example/a", title: "Guide A" },
      { url: "https://docs.example/b", title: "b" }
    ]);
    expect(body).toContain("Guide A — https://docs.example/a");
  });
});
