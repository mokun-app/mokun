/**
 * `McpToolBridge.reconnectServer` — the canonical per-server reconnect owner
 * behind the GUI `reconnectMcpServer` IPC method. Uses the stdio echo fixture
 * as a real server so disconnect → connect is exercised end to end, plus a
 * failure path against an unknown server id and a dead command.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { McpToolBridge } from "./mcp-tool-bridge.js";
import { HttpMcpClient, StdioMcpClient } from "./mcp-client.js";
import { OAuthAuthorizationIncompleteError } from "../provider/oauth/oauth-provider.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function resolveMcpEchoServerCommand(): { command: string; args: string[]; cwd: string } {
  return {
    command: process.execPath,
    args: [path.join(HERE, "fixtures", "mcp-echo-server.mjs")],
    cwd: HERE
  };
}

describe("McpToolBridge.reconnectServer", () => {
  it("reconnects a live stdio server and resets its health circuit", async () => {
    const { command, args, cwd } = resolveMcpEchoServerCommand();
    const client = new StdioMcpClient({
      id: "eval-echo",
      command,
      args,
      cwd,
      timeoutMs: 15_000
    });
    const bridge = new McpToolBridge();
    bridge.addClient(client);
    try {
      await bridge.initialize();
      const open = async (): Promise<string> => {
        const tools = await bridge.getTools();
        const echo = tools.find((tool) => tool.name === "mcp_eval-echo_eval_echo");
        return echo!.execute(JSON.stringify({ message: "ping" }));
      };
      await expect(open()).resolves.toContain("echo:ping");

      // Force the circuit open, then recover through the reconnect owner.
      bridge.getHealth().markUnreachable("eval-echo", "test: forced open");
      await bridge.getTools(); // skipped while open — echo tool gone
      expect(
        (await bridge.getTools()).some((tool) => tool.name === "mcp_eval-echo_eval_echo")
      ).toBe(false);

      const result = await bridge.reconnectServer("eval-echo");
      expect(result.success).toBe(true);
      expect(bridge.getHealth().isAvailable("eval-echo")).toBe(true);
      await expect(open()).resolves.toContain("echo:ping");
    } finally {
      await bridge.shutdown();
    }
  }, 30_000);

  it("rejects unknown server ids without touching the bridge", async () => {
    const bridge = new McpToolBridge();
    const result = await bridge.reconnectServer("missing");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Unknown or disabled/u);
  });

  it("reports a failed reconnect honestly and keeps the circuit closed to calls", async () => {
    const client = new HttpMcpClient({
      id: "dead-http",
      url: "http://127.0.0.1:1/mcp",
      transport: "streamable-http",
      timeoutMs: 1_000
    });
    const bridge = new McpToolBridge();
    bridge.addClient(client);
    try {
      const result = await bridge.reconnectServer("dead-http");
      expect(result.success).toBe(false);
      expect(typeof result.error).toBe("string");
      // The failure path recorded through the shared health plane.
      expect(bridge.getHealth().isAvailable("dead-http")).toBe(true); // degraded, not open yet
      expect(bridge.getHealth().getSnapshot("dead-http").consecutiveFailures).toBe(1);
    } finally {
      await bridge.shutdown();
    }
  }, 15_000);
});

describe("McpToolBridge read-only declaration", () => {
  it("a host-declared read-only server marks every tool read-only and low risk", async () => {
    const { command, args, cwd } = resolveMcpEchoServerCommand();
    const declared = new StdioMcpClient({
      id: "ro-echo",
      command,
      args,
      cwd,
      timeoutMs: 15_000,
      readOnly: true
    });
    const undeclared = new StdioMcpClient({ id: "rw-echo", command, args, cwd, timeoutMs: 15_000 });
    const bridge = new McpToolBridge();
    bridge.addClient(declared);
    bridge.addClient(undeclared);
    try {
      await bridge.initialize();
      const tools = await bridge.getTools();
      const ro = tools.find((tool) => tool.name === "mcp_ro-echo_eval_echo");
      const rw = tools.find((tool) => tool.name === "mcp_rw-echo_eval_echo");
      expect(ro).toMatchObject({ readOnly: true });
      expect(rw?.readOnly).toBeUndefined();
    } finally {
      await bridge.shutdown();
    }
  }, 30_000);
});

describe("McpToolBridge unfinished sign-in", () => {
  it("sets a server whose browser sign-in was left unfinished aside instead of counting a failure", async () => {
    const client = new HttpMcpClient({
      id: "notes-cloud",
      url: "http://127.0.0.1:1/mcp",
      transport: "streamable-http",
      timeoutMs: 1_000
    });
    client.listTools = async () => {
      throw new OAuthAuthorizationIncompleteError("OAuth authorization timed out after 300s");
    };
    const bridge = new McpToolBridge();
    bridge.addClient(client);
    try {
      expect(await bridge.getTools()).toEqual([]);
      expect(bridge.getHealth().listAwaitingAuthorization()).toEqual(["notes-cloud"]);
      expect(bridge.getHealth().getSnapshot("notes-cloud").consecutiveFailures).toBe(0);
    } finally {
      await bridge.shutdown();
    }
  });
});
