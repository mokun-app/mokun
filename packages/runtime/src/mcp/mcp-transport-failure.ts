/**
 * What a failed MCP request says about the connection, and what a client may
 * do about it: reconnect, and repeat a `tools/call` only when that cannot
 * double a side effect.
 */

import { SdkError, SdkErrorCode } from "@modelcontextprotocol/client";

/**
 * How a failed request relates to the connection, from the error's type and
 * code — never its text: a server's own JSON-RPC error ("issue is already
 * closed") is an answer, not a dead transport.
 * - `never-sent`: no connection was made, the request cannot have run;
 * - `connection-lost`: the link broke around the request, which may have run.
 */
export type McpTransportFailure = "never-sent" | "connection-lost";

const NEVER_SENT_ERRNO = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);
const CONNECTION_LOST_ERRNO = new Set([
  "ECONNRESET",
  "EPIPE",
  "ERR_STREAM_DESTROYED",
  "ERR_STREAM_WRITE_AFTER_END",
  "ERR_IPC_CHANNEL_CLOSED",
  "UND_ERR_SOCKET",
  "UND_ERR_CLOSED"
]);
/**
 * Most `cause` links followed when classifying a transport failure.
 * @provenance cap
 */
const MAX_CAUSE_DEPTH = 4;

export function classifyTransportFailure(error: unknown): McpTransportFailure | null {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current instanceof Error; depth += 1) {
    if (SdkError.isInstance(current)) {
      if (current.code === SdkErrorCode.NotConnected) return "never-sent";
      if (
        current.code === SdkErrorCode.ConnectionClosed ||
        current.code === SdkErrorCode.SendFailed
      ) {
        return "connection-lost";
      }
      return null;
    }
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") {
      if (NEVER_SENT_ERRNO.has(code)) return "never-sent";
      if (CONNECTION_LOST_ERRNO.has(code)) return "connection-lost";
    }
    current = current.cause;
  }
  // undici reports a dropped fetch as a bare TypeError("fetch failed") whose cause carries the errno.
  return error instanceof TypeError && error.message === "fetch failed" ? "connection-lost" : null;
}

/** What the caller knows about a tool that the client cannot see. */
export interface McpCallOptions {
  /** Repeating the call after a lost connection is harmless (read-only or idempotent tool). */
  replaySafe?: boolean;
}

/**
 * A `tools/call` failed on the transport: reconnect so later calls work, and
 * repeat the call only when it provably never left or is harmless to repeat.
 * Otherwise the model is told the outcome is unknown — a silent second send
 * would double any side effect the first one already had.
 */
export async function recoverToolCall<T>(
  target: { serverId: string; toolName: string; replaySafe: boolean },
  error: unknown,
  reconnect: () => Promise<void>,
  replay: () => Promise<T>
): Promise<T> {
  const failure = classifyTransportFailure(error);
  if (!failure) throw error;

  console.warn(`[mcp:${target.serverId}] Connection lost, attempting reconnect…`);
  try {
    await reconnect();
  } catch (reconnectError) {
    console.error(`[mcp:${target.serverId}] Reconnect failed:`, reconnectError);
    throw error;
  }
  if (failure === "connection-lost" && !target.replaySafe) {
    throw new Error(
      `MCP server ${target.serverId} dropped the connection during "${target.toolName}". ` +
        `The call may or may not have run, so it was not repeated; the connection is restored. ` +
        `Check the current state before retrying.`,
      { cause: error }
    );
  }
  try {
    const result = await replay();
    console.error(`[mcp:${target.serverId}] Reconnected successfully`);
    return result;
  } catch (retryError) {
    console.error(`[mcp:${target.serverId}] Retry after reconnect failed:`, retryError);
    throw error;
  }
}
