/** One call through the bridge: circuit check, connect, run, and what a failure does to the server. */

import { currentShellTaskOwner } from "../tools/shell/shell-task-owner.js";
import type { ToolImageDeps } from "../tools/tool-result-vision.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import type { HttpMcpClient, StdioMcpClient } from "./mcp-client.js";
import type { McpServerHealth } from "./mcp-server-health.js";
import { formatMcpCircuitOpenError, formatMcpSdkCallResult } from "./mcp-result.js";
import { isSoftMcpFailure, parseToolArgs } from "./mcp-tool-bridge-helpers.js";

/** What a call reads from the bridge it goes through. */
export interface McpCallHost {
  health: McpServerHealth;
  connect(client: StdioMcpClient | HttpMcpClient, signal: AbortSignal): Promise<void>;
  unavailable(serverId: string): void;
  imageDeps(sessionId: string | undefined): ToolImageDeps | undefined;
  /** Marks a call open for `sessionId`; the returned function closes it. */
  noteCallInFlight(serverId: string, sessionId: string): () => void;
  readAppResource(serverId: string, uri: string): Promise<unknown>;
}

export interface McpToolCall {
  rawToolName: string;
  bridgedName: string;
  args: string;
  outputSchema: Record<string, unknown> | undefined;
  uiResourceUri: string | undefined;
  replaySafe: boolean;
}

export async function runMcpToolCall(
  host: McpCallHost,
  client: StdioMcpClient | HttpMcpClient,
  { rawToolName, bridgedName, args, outputSchema, uiResourceUri, replaySafe }: McpToolCall
): Promise<string> {
  if (!host.health.isAvailable(client.id)) {
    const snap = host.health.getSnapshot(client.id);
    return formatMcpCircuitOpenError(client.id, bridgedName, snap.lastError ?? undefined);
  }

  const parsedArgs = parseToolArgs(args, bridgedName);
  const signal = AbortSignal.timeout(client.deadlineMs("call"));
  if (!client.sdkClient) {
    try {
      await host.connect(client, signal);
      host.health.recordSuccess(client.id);
    } catch (error) {
      const msg = unknownErrorMessage(error);
      const { opened } = host.health.recordFailure(client.id, msg);
      if (opened) host.unavailable(client.id);
      throw error;
    }
  }
  const caller = currentShellTaskOwner()?.sessionId;
  const images: ToolImageDeps = host.imageDeps(caller) ?? (caller ? { sessionId: caller } : {});
  const callEnded = caller ? host.noteCallInFlight(client.id, caller) : undefined;
  try {
    const output = uiResourceUri
      ? await formatAppToolResult(
          host,
          client.id,
          rawToolName,
          await client.callToolResult(rawToolName, parsedArgs, signal, { replaySafe }),
          outputSchema,
          uiResourceUri,
          images
        )
      : await client.callTool(
          rawToolName,
          parsedArgs,
          signal,
          outputSchema,
          { replaySafe },
          images
        );
    // Soft MCP isError (app-level: page missing, bad JQL, …) must NOT open
    // the circuit — only transport/timeout throws count as infrastructure.
    if (!isSoftMcpFailure(output)) {
      host.health.recordSuccess(client.id);
    }
    return output;
  } catch (error) {
    const msg = unknownErrorMessage(error);
    const { opened } = host.health.recordFailure(client.id, msg);
    if (opened) host.unavailable(client.id);
    throw error;
  } finally {
    callEnded?.();
  }
}

/**
 * Model text for a tool with a view (same bytes as `callTool`), plus the
 * preserved result on the GUI channel; warms the view resource cache.
 */
function formatAppToolResult(
  host: McpCallHost,
  serverId: string,
  toolName: string,
  raw: unknown,
  outputSchema: Record<string, unknown> | undefined,
  uiResourceUri: string,
  images: ToolImageDeps
): Promise<string> {
  const record = (raw && typeof raw === "object" ? raw : {}) as Parameters<
    typeof formatMcpSdkCallResult
  >[0];
  host.readAppResource(serverId, uiResourceUri).catch((error: unknown) => {
    console.warn(
      `[mcp:${serverId}] view ${uiResourceUri} not readable: ${unknownErrorMessage(error)}`
    );
  });
  return formatMcpSdkCallResult(record, {
    serverId,
    toolName,
    uiResourceUri,
    images,
    ...(outputSchema ? { outputSchema } : {})
  });
}

export async function runMcpResourceOp(
  host: McpCallHost,
  serverId: string,
  toolName: string,
  run: () => Promise<string>
): Promise<string> {
  if (!host.health.isAvailable(serverId)) {
    const snap = host.health.getSnapshot(serverId);
    return formatMcpCircuitOpenError(serverId, toolName, snap.lastError ?? undefined);
  }
  try {
    const output = await run();
    host.health.recordSuccess(serverId);
    return output;
  } catch (error) {
    const msg = unknownErrorMessage(error);
    const { opened } = host.health.recordFailure(serverId, msg);
    if (opened) host.unavailable(serverId);
    throw error;
  }
}
