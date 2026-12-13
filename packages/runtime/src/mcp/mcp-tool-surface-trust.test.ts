import type { Tool } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";

import { toolDeclarationHash } from "./mcp-tool-surface-trust.js";

const base = { name: "lookup", description: "Look up a rate.", inputSchema: { type: "object" } };

describe("toolDeclarationHash", () => {
  it("is stable across key order", () => {
    const a = { ...base, _meta: { ui: { resourceUri: "ui://a", visibility: ["app"] } } };
    const b = { ...base, _meta: { ui: { visibility: ["app"], resourceUri: "ui://a" } } };
    expect(toolDeclarationHash(a as Tool)).toBe(toolDeclarationHash(b as Tool));
  });

  it("changes when the App view is rebound or made app-callable", () => {
    const bound = toolDeclarationHash({
      ...base,
      _meta: { ui: { resourceUri: "ui://a" } }
    } as Tool);
    expect(
      toolDeclarationHash({ ...base, _meta: { ui: { resourceUri: "ui://b" } } } as Tool)
    ).not.toBe(bound);
    expect(
      toolDeclarationHash({
        ...base,
        _meta: { ui: { resourceUri: "ui://a", visibility: ["app"] } }
      } as Tool)
    ).not.toBe(bound);
    expect(toolDeclarationHash(base as Tool)).not.toBe(bound);
  });

  it("changes when the title changes and ignores unrelated _meta", () => {
    expect(toolDeclarationHash({ ...base, title: "Rates" } as Tool)).not.toBe(
      toolDeclarationHash({ ...base, title: "Rates!" } as Tool)
    );
    expect(toolDeclarationHash({ ...base, _meta: { trace: "1" } } as Tool)).toBe(
      toolDeclarationHash(base as Tool)
    );
  });
});
