import { SdkError, SdkErrorCode } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";

import { opClass, recordDuration, resolveDeadline } from "../utils/learned-deadline.js";
import {
  mcpConfiguredTimeoutMs,
  mcpDeadlineMs,
  mcpLiveCallCeilingMs,
  mcpOperationClass,
  mcpOuterDeadlineMs,
  withMcpDeadline
} from "./mcp-deadline.js";
import { DEFAULT_MCP_TIMEOUT_MS } from "../contracts/mcp-types.js";

const BOUNDS = {
  floorMs: DEFAULT_MCP_TIMEOUT_MS,
  ceilingMs: 120_000,
  priorMs: DEFAULT_MCP_TIMEOUT_MS
};

function requestTimeout(): SdkError {
  return new SdkError(SdkErrorCode.RequestTimeout, "Request timed out", { timeout: 1 });
}

describe("mcpConfiguredTimeoutMs", () => {
  it("treats a user value as authoritative and the filled-in default as unset", () => {
    expect(mcpConfiguredTimeoutMs(45_000)).toBe(45_000);
    expect(mcpConfiguredTimeoutMs(DEFAULT_MCP_TIMEOUT_MS)).toBeUndefined();
    expect(mcpConfiguredTimeoutMs(undefined)).toBeUndefined();
    expect(mcpConfiguredTimeoutMs(0)).toBeUndefined();
  });
});

describe("withMcpDeadline", () => {
  it("uses the prior before samples and keys the class by operation and server", async () => {
    expect(mcpOperationClass("call", "calendar")).toBe(opClass("mcp", "call", "calendar"));
    expect(mcpDeadlineMs("fresh-server", "call", undefined)).toBe(DEFAULT_MCP_TIMEOUT_MS);
    let seen = 0;
    await withMcpDeadline("fresh-server", "call", undefined, async (ms) => {
      seen = ms;
    });
    expect(seen).toBe(DEFAULT_MCP_TIMEOUT_MS);
    expect(resolveDeadline(mcpOperationClass("call", "fresh-server"), BOUNDS).samples).toBe(1);
  });

  it("never measures or overrides a configured timeout", async () => {
    let seen = 0;
    await withMcpDeadline("pinned-server", "call", 5_000, async (ms) => {
      seen = ms;
    });
    expect(seen).toBe(5_000);
    expect(mcpDeadlineMs("pinned-server", "call", 5_000)).toBe(5_000);
    expect(resolveDeadline(mcpOperationClass("call", "pinned-server"), BOUNDS).samples).toBe(0);
  });

  it("backs the next deadline off after a timeout and names the cut", async () => {
    const failure = withMcpDeadline("slow-server", "call", undefined, async () => {
      throw requestTimeout();
    });
    await expect(failure).rejects.toThrow(/Request timed out \(cut at 30000 ms \(prior\)\)/);
    expect(mcpDeadlineMs("slow-server", "call", undefined)).toBe(2 * DEFAULT_MCP_TIMEOUT_MS);
    // Another operation of the same server is a different class.
    expect(mcpDeadlineMs("slow-server", "list", undefined)).toBe(DEFAULT_MCP_TIMEOUT_MS);
  });

  it("caps repeated back-off and recognizes a signal timeout", async () => {
    for (let i = 0; i < 6; i += 1) {
      await withMcpDeadline("hung-server", "connect", undefined, async () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      }).catch(() => undefined);
    }
    expect(mcpDeadlineMs("hung-server", "connect", undefined)).toBe(120_000);
  });

  it("does not learn from other failures", async () => {
    await expect(
      withMcpDeadline("broken-server", "list", undefined, async () => {
        throw new Error("ECONNREFUSED");
      })
    ).rejects.toThrow("ECONNREFUSED");
    expect(resolveDeadline(mcpOperationClass("list", "broken-server"), BOUNDS)).toMatchObject({
      samples: 0,
      backoff: 0
    });
  });

  it("grows the deadline for a server whose calls take long", () => {
    const key = mcpOperationClass("call", "report-server");
    for (let i = 0; i < 20; i += 1) recordDuration(key, 40_000, "ok");
    expect(mcpDeadlineMs("report-server", "call", undefined)).toBe(80_000);
  });

  it("bounds a call by its live ceiling and every other operation by its request deadline", () => {
    expect(mcpOuterDeadlineMs("outer-server", "call", undefined)).toBe(
      mcpLiveCallCeilingMs(undefined)
    );
    expect(mcpLiveCallCeilingMs(undefined)).toBeGreaterThan(120_000);
    expect(mcpOuterDeadlineMs("outer-server", "list", undefined)).toBe(DEFAULT_MCP_TIMEOUT_MS);
    // A user timeout longer than the live ceiling wins.
    expect(mcpLiveCallCeilingMs(3 * 60 * 60_000)).toBe(3 * 60 * 60_000);
  });
});
