import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  assertSupportedMcpTransport,
  MCP_SSE_UNSUPPORTED,
  readAndValidateMcpFile
} from "./validator.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("readAndValidateMcpFile", () => {
  it("accepts valid stdio server", async () => {
    const dir = await makeTempDir("mokun-mcp-validator-");
    const filePath = path.join(dir, "valid.json");

    await writeFile(
      filePath,
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          {
            name: "filesystem",
            transport: "stdio",
            enabled: true,
            timeoutMs: 30000,
            command: "node",
            args: ["server.js"]
          }
        ]
      }),
      "utf8"
    );

    const result = await readAndValidateMcpFile({
      kind: "fragment",
      filePath,
      priority: 2,
      order: 0
    });

    expect(result.issues.length).toBe(0);
    expect(result.source?.config.servers.length).toBe(1);
  });

  it("converts a Claude-Desktop mcpServers map with a url into a remote server", async () => {
    const dir = await makeTempDir("mokun-mcp-validator-");
    const filePath = path.join(dir, "atlassian.json");

    await writeFile(
      filePath,
      JSON.stringify({
        mcpServers: {
          atlassian: { url: "https://mcp.atlassian.com/v1/mcp/authv2" }
        }
      }),
      "utf8"
    );

    const result = await readAndValidateMcpFile({
      kind: "global",
      filePath,
      priority: 1,
      order: 0
    });

    expect(result.issues.length).toBe(0);
    const server = result.source?.config.servers[0];
    expect(server?.transport).toBe("streamable-http");
    expect(server?.url).toBe("https://mcp.atlassian.com/v1/mcp/authv2");
    expect(server?.command).toBeUndefined();
  });

  it("keeps oauth, cwd and headers from an mcpServers map", async () => {
    const dir = await makeTempDir("mokun-mcp-validator-");
    const filePath = path.join(dir, "oauth.json");
    await writeFile(
      filePath,
      JSON.stringify({
        mcpServers: {
          linear: {
            url: "https://mcp.linear.app/mcp",
            headers: { "X-Team": "core" },
            oauth: { clientId: "abc", grantType: "client_credentials", bogus: 1 }
          },
          local: { command: "node", args: ["s.js"], cwd: "/tmp" }
        }
      }),
      "utf8"
    );
    const result = await readAndValidateMcpFile({
      kind: "global",
      filePath,
      priority: 1,
      order: 0
    });
    expect(result.issues).toEqual([]);
    const [linear, local] = result.source?.config.servers ?? [];
    expect(linear?.oauth).toEqual({ clientId: "abc", grantType: "client_credentials" });
    expect(linear?.headers).toEqual({ "X-Team": "core" });
    expect(local?.cwd).toBe("/tmp");
  });

  it("keeps a valid oauth.callbackPort and drops invalid or unknown oauth fields", async () => {
    const dir = await makeTempDir("mokun-mcp-validator-");
    const filePath = path.join(dir, "oauth-port.json");
    const remote = (name: string, url: string, oauth: unknown) => ({
      name,
      transport: "streamable-http",
      enabled: true,
      timeoutMs: 30000,
      url,
      oauth
    });
    await writeFile(
      filePath,
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          remote("pinned", "https://a.example.com/mcp", {
            clientId: "abc",
            callbackPort: 57057,
            bogus: 1
          }),
          remote("string-port", "https://b.example.com/mcp", { callbackPort: "57057" }),
          remote("low-port", "https://c.example.com/mcp", { clientId: "abc", callbackPort: 80 })
        ]
      }),
      "utf8"
    );

    const result = await readAndValidateMcpFile({
      kind: "global",
      filePath,
      priority: 1,
      order: 0
    });

    expect(result.issues).toEqual([]);
    const [pinned, stringPort, lowPort] = result.source?.config.servers ?? [];
    expect(pinned?.oauth).toEqual({ clientId: "abc", callbackPort: 57057 });
    expect(stringPort?.oauth).toBeUndefined();
    expect(lowPort?.oauth).toEqual({ clientId: "abc" });
  });

  it("keeps oauth.callbackPort from a foreign mcpServers map", async () => {
    const dir = await makeTempDir("mokun-mcp-validator-");
    const filePath = path.join(dir, "oauth-port-foreign.json");
    await writeFile(
      filePath,
      JSON.stringify({
        mcpServers: {
          remote: {
            url: "https://mcp.example.com/mcp",
            oauth: { callbackPort: 57057, bogus: 1 }
          }
        }
      }),
      "utf8"
    );

    const result = await readAndValidateMcpFile({
      kind: "global",
      filePath,
      priority: 1,
      order: 0
    });

    expect(result.issues).toEqual([]);
    expect(result.source?.config.servers[0]?.oauth).toEqual({ callbackPort: 57057 });
  });

  it("honors an explicit sse type in the mcpServers map", async () => {
    const dir = await makeTempDir("mokun-mcp-validator-");
    const filePath = path.join(dir, "sse.json");

    await writeFile(
      filePath,
      JSON.stringify({
        mcpServers: {
          remote: { url: "https://example.com/sse", type: "sse" }
        }
      }),
      "utf8"
    );

    const result = await readAndValidateMcpFile({
      kind: "global",
      filePath,
      priority: 1,
      order: 0
    });

    expect(result.source?.config.servers[0]?.transport).toBe("sse");
  });

  it("preserves headers on a native remote server", async () => {
    const dir = await makeTempDir("mokun-mcp-validator-");
    const filePath = path.join(dir, "headers.json");

    await writeFile(
      filePath,
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          {
            name: "jira",
            transport: "streamable-http",
            enabled: true,
            timeoutMs: 30000,
            url: "https://example.com/mcp",
            headers: { Authorization: "Bearer abc" }
          }
        ]
      }),
      "utf8"
    );

    const result = await readAndValidateMcpFile({
      kind: "fragment",
      filePath,
      priority: 2,
      order: 0
    });

    expect(result.issues.length).toBe(0);
    expect(result.source?.config.servers[0]?.headers).toEqual({ Authorization: "Bearer abc" });
  });

  it("rejects invalid mixed transport fields", async () => {
    const dir = await makeTempDir("mokun-mcp-validator-");
    const filePath = path.join(dir, "invalid.json");

    await writeFile(
      filePath,
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          {
            name: "bad",
            transport: "stdio",
            enabled: true,
            timeoutMs: 2000,
            command: "node",
            url: "http://localhost:8080/sse"
          }
        ]
      }),
      "utf8"
    );

    const result = await readAndValidateMcpFile({
      kind: "fragment",
      filePath,
      priority: 2,
      order: 0
    });

    expect(
      result.issues.some((issue) => issue.message.includes("requires command and forbids url"))
    ).toBe(true);
    expect(result.source?.config.servers.length).toBe(0);
  });

  it("keeps a per-tool deny list on native servers", async () => {
    const dir = await makeTempDir("mokun-mcp-validator-");
    const filePath = path.join(dir, "deny.json");

    await writeFile(
      filePath,
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          {
            name: "github",
            transport: "stdio",
            enabled: true,
            timeoutMs: 30000,
            command: "github-mcp",
            disabledTools: ["create_issue", "delete_repo", ""]
          }
        ]
      }),
      "utf8"
    );

    const result = await readAndValidateMcpFile({
      kind: "global",
      filePath,
      priority: 1,
      order: 0
    });

    expect(result.issues.length).toBe(0);
    expect(result.source?.config.servers[0]?.disabledTools).toEqual([
      "create_issue",
      "delete_repo"
    ]);
  });
});

describe("assertSupportedMcpTransport", () => {
  it("rejects sse and allows stdio and streamable-http", () => {
    expect(() => assertSupportedMcpTransport("sse")).toThrow(MCP_SSE_UNSUPPORTED);
    expect(() => assertSupportedMcpTransport("stdio")).not.toThrow();
    expect(() => assertSupportedMcpTransport("streamable-http")).not.toThrow();
  });
});
