/**
 * stdio against a server that speaks only the 2026-07-28 revision: the legacy
 * `initialize` is refused, the client falls forward to `server/discover` and
 * remembers the verdict for the next connect of the same launch.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { StdioMcpClient } from "./mcp-client.js";
import { stdioEraKey, stdioEraPrior } from "./mcp-capabilities.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function fixtureClient(id: string, fixture: string): StdioMcpClient {
  return new StdioMcpClient({
    id,
    command: process.execPath,
    args: [path.join(HERE, "fixtures", fixture)],
    cwd: HERE,
    timeoutMs: 15_000
  });
}

describe("stdio MCP era", () => {
  it("falls forward to 2026-07-28 for a server that refuses initialize", async () => {
    const client = fixtureClient("modern-only", "mcp-modern-only-server.mjs");
    try {
      await client.connect();
      expect(client.sdkClient?.getProtocolEra()).toBe("modern");
      expect((await client.listTools()).map((tool) => tool.name)).toEqual(["echo"]);
      expect(await client.callTool("echo", { text: "hello" })).toContain("hello");

      // The next connect of the same launch adopts the remembered verdict.
      await client.disconnect();
      await client.connect();
      expect(client.sdkClient?.getProtocolEra()).toBe("modern");
      expect(await client.callTool("echo", { text: "again" })).toContain("again");
    } finally {
      await client.disconnect();
    }
  });

  it("keeps a 2025 server on initialize and remembers nothing for it", async () => {
    const client = fixtureClient("legacy-serving", "mcp-progress-server.mjs");
    try {
      await client.connect();
      expect(client.sdkClient?.getProtocolEra()).toBe("legacy");
      const key = stdioEraKey({
        command: process.execPath,
        args: [path.join(HERE, "fixtures", "mcp-progress-server.mjs")],
        cwd: HERE
      });
      expect(stdioEraPrior(key)).toEqual({ kind: "legacy" });
    } finally {
      await client.disconnect();
    }
  });
});
