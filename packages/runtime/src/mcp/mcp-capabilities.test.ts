import { describe, expect, it } from "vitest";

import { buildClientCapabilities, resolveMcpVersionNegotiation } from "./mcp-capabilities.js";

describe("buildClientCapabilities", () => {
  it("declares nothing when no handlers are supplied", () => {
    expect(buildClientCapabilities()).toEqual({});
    expect(buildClientCapabilities({})).toEqual({});
  });

  it("advertises a capability only when its handler is present", () => {
    expect(buildClientCapabilities({ roots: () => [] })).toEqual({
      roots: { listChanged: true }
    });
    expect(buildClientCapabilities({ elicitation: async () => ({}) as never })).toEqual({
      elicitation: {}
    });
  });

  it("does not advertise elicitation when only list-change is wired", () => {
    // onListChanged registers a notification handler but must not claim a
    // server-facing capability Mokun cannot fulfil.
    expect(buildClientCapabilities({ onListChanged: () => {} })).toEqual({});
  });

  it("declares the MCP Apps UI extension only for a host that renders views", () => {
    expect(buildClientCapabilities({ mcpApps: true })).toEqual({
      extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } }
    });
    expect(buildClientCapabilities({ mcpApps: false })).toEqual({});
  });

  it("declares the Skills extension only for a host that mirrors skills, beside MCP Apps", () => {
    expect(buildClientCapabilities({ skills: true })).toEqual({
      extensions: { "io.modelcontextprotocol/skills": {} }
    });
    expect(buildClientCapabilities({ mcpApps: true, skills: true }).extensions).toEqual({
      "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] },
      "io.modelcontextprotocol/skills": {}
    });
  });

  it("combines multiple handlers", () => {
    const capabilities = buildClientCapabilities({
      roots: () => [],
      elicitation: async () => ({}) as never
    });
    expect(capabilities).toEqual({
      roots: { listChanged: true },
      elicitation: {}
    });
  });
});

describe("resolveMcpVersionNegotiation", () => {
  it("probes 2026 only on streamable-http; stdio stays legacy", () => {
    expect(resolveMcpVersionNegotiation("streamable-http")).toEqual({ mode: "auto" });
    expect(resolveMcpVersionNegotiation("stdio")).toEqual({ mode: "legacy" });
  });
});
