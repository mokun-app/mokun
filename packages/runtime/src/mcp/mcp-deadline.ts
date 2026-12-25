/**
 * Request deadlines of MCP servers. A server's `timeoutMs` in mcp.json stays
 * authoritative; a server without one gets a deadline learned from its own
 * latency (`utils/learned-deadline.ts`), keyed by operation and server name,
 * never by tool arguments.
 */

import { SdkError, SdkErrorCode } from "@modelcontextprotocol/client";

import {
  describeCut,
  opClass,
  resolveDeadline,
  startLearnedDeadline,
  type DeadlineBounds,
  type OpClass
} from "../utils/learned-deadline.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { DEFAULT_MCP_TIMEOUT_MS } from "../contracts/mcp-types.js";

export type McpOperation = "connect" | "list" | "call";

/**
 * Safety cap: what one hung server may cost a single connect, listing or tool call.
 * @provenance cap
 */
const MCP_DEADLINE_CEILING_MS = 120_000;

/**
 * The user's own timeout, or undefined when the entry carries none. Every
 * writer fills in the default (the Mac add-server sheet, the bundled seeds), so the default itself reads as "not configured".
 */
export function mcpConfiguredTimeoutMs(timeoutMs: number | undefined): number | undefined {
  return timeoutMs && timeoutMs > 0 && timeoutMs !== DEFAULT_MCP_TIMEOUT_MS ? timeoutMs : undefined;
}

/**
 * What one tool call may cost while its server keeps reporting progress: each
 * `notifications/progress` restarts the silence deadline (an image or video
 * job runs for minutes), this bounds the whole call.
 * @provenance cap
 */
const MCP_LIVE_CALL_CEILING_MS = 30 * 60_000;

/** The whole-call bound of a `tools/call` that keeps reporting progress; a longer user timeout wins. */
export function mcpLiveCallCeilingMs(timeoutMs: number | undefined): number {
  return Math.max(MCP_LIVE_CALL_CEILING_MS, mcpConfiguredTimeoutMs(timeoutMs) ?? 0);
}

export function mcpOperationClass(operation: McpOperation, serverId: string): OpClass {
  return opClass("mcp", operation, serverId);
}

/**
 * Floor = prior: a request the server needs 28 s for must not be cut shorter
 * just because most were fast; the learned deadline only ever grows.
 */
function mcpBounds(): DeadlineBounds {
  return {
    floorMs: DEFAULT_MCP_TIMEOUT_MS,
    ceilingMs: MCP_DEADLINE_CEILING_MS,
    priorMs: DEFAULT_MCP_TIMEOUT_MS
  };
}

/**
 * The bridge's outer signal for an operation: a call is bounded by its live
 * ceiling (its silence deadline is the request's own timeout), the rest by
 * their request deadline.
 */
export function mcpOuterDeadlineMs(
  serverId: string,
  operation: McpOperation,
  timeoutMs: number | undefined
): number {
  return operation === "call"
    ? mcpLiveCallCeilingMs(timeoutMs)
    : mcpDeadlineMs(serverId, operation, timeoutMs);
}

/** The silence deadline a request gets right now. */
export function mcpDeadlineMs(
  serverId: string,
  operation: McpOperation,
  timeoutMs: number | undefined
): number {
  return (
    mcpConfiguredTimeoutMs(timeoutMs) ??
    resolveDeadline(mcpOperationClass(operation, serverId), mcpBounds()).ms
  );
}

function isMcpTimeout(error: unknown): boolean {
  if (SdkError.isInstance(error) && error.code === SdkErrorCode.RequestTimeout) return true;
  return error instanceof Error && error.name === "TimeoutError";
}

/** Run one MCP request with its deadline; a configured server is not measured. */
export async function withMcpDeadline<T>(
  serverId: string,
  operation: McpOperation,
  timeoutMs: number | undefined,
  run: (deadlineMs: number) => Promise<T>
): Promise<T> {
  const configured = mcpConfiguredTimeoutMs(timeoutMs);
  if (configured !== undefined) return await run(configured);
  const learned = startLearnedDeadline({
    key: mcpOperationClass(operation, serverId),
    ...mcpBounds()
  });
  try {
    const result = await run(learned.deadline.ms);
    learned.settle("ok");
    return result;
  } catch (error) {
    if (!isMcpTimeout(error)) {
      learned.settle("error");
      throw error;
    }
    learned.settle("timeout");
    throw new Error(`${unknownErrorMessage(error)} (${describeCut(learned.deadline)})`, {
      cause: error
    });
  }
}
