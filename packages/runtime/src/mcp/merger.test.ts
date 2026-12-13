import { describe, expect, it } from "vitest";

import { buildEffectiveMcpConfig } from "./merger.js";

describe("buildEffectiveMcpConfig", () => {
  it("applies priority order global < fragments < project", () => {
    const result = buildEffectiveMcpConfig({
      sources: [
        {
          kind: "global",
          filePath: "/global/mcp.json",
          priority: 1,
          order: 0,
          config: {
            schemaVersion: "1.0.0",
            servers: [
              {
                name: "github",
                transport: "sse",
                enabled: true,
                timeoutMs: 1000,
                url: "https://global.example/sse"
              }
            ]
          }
        },
        {
          kind: "fragment",
          filePath: "/repo/.mokun/mcp.d/a.json",
          priority: 2,
          order: 0,
          config: {
            schemaVersion: "1.0.0",
            servers: [
              {
                name: "github",
                transport: "sse",
                enabled: true,
                timeoutMs: 1000,
                url: "https://fragment.example/sse"
              }
            ]
          }
        },
        {
          kind: "project",
          filePath: "/repo/.mokun/mcp.json",
          priority: 3,
          order: 0,
          config: {
            schemaVersion: "1.0.0",
            servers: [
              {
                name: "github",
                transport: "sse",
                enabled: true,
                timeoutMs: 1000,
                url: "https://project.example/sse"
              }
            ]
          }
        }
      ],
      issues: []
    });

    expect(result.effective.servers).toHaveLength(1);
    expect(result.effective.servers[0]?.url).toBe("https://project.example/sse");
    expect(result.warnings.length).toBe(2);
  });
});
