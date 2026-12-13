import { ProtocolError, SdkError, SdkErrorCode } from "@modelcontextprotocol/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HttpMcpClient, StdioMcpClient } from "./mcp-client.js";
import { MCP_SSE_UNSUPPORTED } from "./validator.js";
import { classifyTransportFailure } from "./mcp-transport-failure.js";

describe("classifyTransportFailure", () => {
  it("reads the SDK's error codes, not the message text", () => {
    expect(
      classifyTransportFailure(new SdkError(SdkErrorCode.ConnectionClosed, "Connection closed"))
    ).toBe("connection-lost");
    expect(classifyTransportFailure(new SdkError(SdkErrorCode.NotConnected, "Not connected"))).toBe(
      "never-sent"
    );
    expect(
      classifyTransportFailure(new SdkError(SdkErrorCode.RequestTimeout, "Request timed out"))
    ).toBeNull();
  });

  it("does not mistake a server's own JSON-RPC error for a dead transport", () => {
    expect(
      classifyTransportFailure(new ProtocolError(-32603, "Issue is already closed"))
    ).toBeNull();
    expect(
      classifyTransportFailure(new Error("Transport layer rejected: board closed"))
    ).toBeNull();
  });

  it("classifies socket errnos, through the cause chain", () => {
    const refused = Object.assign(new Error("connect failed"), { code: "ECONNREFUSED" });
    expect(classifyTransportFailure(refused)).toBe("never-sent");
    const reset = new TypeError("fetch failed", {
      cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" })
    });
    expect(classifyTransportFailure(reset)).toBe("connection-lost");
    expect(classifyTransportFailure(new TypeError("fetch failed"))).toBe("connection-lost");
  });
});

describe("HttpMcpClient with a legacy sse entry", () => {
  it("fails the connect with the transport error and dials nothing", async () => {
    const baseFetch = vi.fn();
    const client = new HttpMcpClient({
      id: "old",
      url: "https://mcp.example.com/sse",
      transport: "sse",
      baseFetch
    });
    await expect(client.connect()).rejects.toThrow(MCP_SSE_UNSUPPORTED);
    expect(baseFetch).not.toHaveBeenCalled();
  });
});

describe("StdioMcpClient.callToolResult after a lost connection", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  /** A client whose first request fails with `firstError`, and whose reconnect installs a working one. */
  function clientFailingWith(firstError: Error): {
    client: StdioMcpClient;
    first: ReturnType<typeof vi.fn>;
    second: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
  } {
    const client = new StdioMcpClient({ id: "tracker", command: "unused" });
    const first = vi.fn().mockRejectedValue(firstError);
    const second = vi.fn().mockResolvedValue({ content: [{ type: "text", text: "created" }] });
    const internals = client as unknown as { client: unknown };
    internals.client = { request: first };
    const connect = vi.fn(async () => {
      internals.client = { request: second };
    });
    vi.spyOn(client, "connect").mockImplementation(connect);
    vi.spyOn(client, "disconnect").mockResolvedValue(undefined);
    return { client, first, second, connect };
  }

  it("reconnects but does not send a side-effecting call a second time", async () => {
    const { client, second, connect } = clientFailingWith(
      new SdkError(SdkErrorCode.ConnectionClosed, "Connection closed")
    );

    await expect(client.callToolResult("create_issue", { title: "x" })).rejects.toThrow(
      /may or may not have run/
    );
    expect(connect).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it("repeats the call when the tool is read-only or idempotent", async () => {
    const { client, second } = clientFailingWith(
      new SdkError(SdkErrorCode.ConnectionClosed, "Connection closed")
    );

    await expect(
      client.callToolResult("get_issue", { id: 1 }, undefined, { replaySafe: true })
    ).resolves.toEqual({ content: [{ type: "text", text: "created" }] });
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("repeats a call that provably never left the process", async () => {
    const { client, second } = clientFailingWith(
      new SdkError(SdkErrorCode.NotConnected, "Not connected")
    );

    await expect(client.callToolResult("create_issue", {})).resolves.toBeDefined();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("passes a server's JSON-RPC error through without reconnecting or repeating", async () => {
    const serverError = new ProtocolError(-32603, "Issue is already closed");
    const { client, second, connect } = clientFailingWith(serverError);

    await expect(client.callToolResult("close_issue", { id: 1 })).rejects.toBe(serverError);
    expect(connect).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });
});
