/**
 * A folder named in a stdio server's launch arguments stays in its
 * `roots/list`: a server that replaces its command-line folders with the
 * client's roots must not lose the one the user configured.
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { StdioMcpClient } from "./mcp-client.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

describe("roots/list of a stdio server with a configured folder", () => {
  it("lists the host's roots plus the folder its launch names", async () => {
    const configured = makeTempDirSync("mokun-configured-notes-");
    const workspace = makeTempDirSync("mokun-chat-workspace-");
    const workspaceUri = pathToFileURL(workspace).href;
    const client = new StdioMcpClient({
      id: "roots-probe",
      command: process.execPath,
      args: [path.join(HERE, "fixtures", "mcp-roots-server.mjs"), configured],
      cwd: HERE,
      timeoutMs: 15_000,
      handlers: { roots: () => [{ uri: workspaceUri, name: "workspace" }] }
    });
    try {
      await client.connect();
      const roots: unknown = JSON.parse(await client.callTool("list_roots", {}));
      expect(roots).toEqual([
        { uri: workspaceUri, name: "workspace" },
        { uri: pathToFileURL(configured).href, name: "configured folder" }
      ]);
    } finally {
      await client.disconnect();
    }
  }, 30_000);
});
