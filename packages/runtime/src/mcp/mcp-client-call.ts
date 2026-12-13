import type { Client } from "@modelcontextprotocol/client";

import { captureToolProgress } from "../tools/tool-progress.js";
import type { ToolImageDeps } from "../tools/tool-result-vision.js";
import { logRuntimeEvent } from "../utils/runtime-log.js";
import { mcpLiveCallCeilingMs, withMcpDeadline } from "./mcp-deadline.js";
import { callRequestOptions, formatCallToolResult } from "./mcp-client-request.js";
import { recoverToolCall, type McpCallOptions } from "./mcp-transport-failure.js";

/** What a transport client offers the one `tools/call` path both transports share. */
export interface McpCallHost {
  readonly id: string;
  readonly config: { readonly id: string; readonly timeoutMs?: number | undefined };
  readonly sdkClient: Client | null;
  withAuthorization<T>(
    run: (sdk: Client, signal: AbortSignal | undefined) => Promise<T>,
    signal?: AbortSignal
  ): Promise<T>;
  connect(signal?: AbortSignal): Promise<void>;
  disconnect(): Promise<void>;
}

/** The raw `CallToolResult` — MCP Apps preserve it for the tool's view. A lost connection is reopened and the call replayed only when that is safe. */
export async function callMcpToolResult(
  host: McpCallHost,
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
  options: McpCallOptions = {}
): Promise<unknown> {
  if (!host.sdkClient) throw new Error(`MCP client ${host.id} not connected`);
  const { id, timeoutMs } = host.config;
  const progress = captureToolProgress();
  const call = (sdk: Client, requestSignal: AbortSignal | undefined) =>
    withMcpDeadline(id, "call", timeoutMs, (ms) =>
      sdk.request(
        { method: "tools/call", params: { name, arguments: args } },
        callRequestOptions(ms, mcpLiveCallCeilingMs(timeoutMs), requestSignal, progress)
      )
    );

  try {
    return await host.withAuthorization(call, signal);
  } catch (error) {
    return recoverToolCall(
      { serverId: id, toolName: name, replaySafe: options.replaySafe === true },
      error,
      async () => {
        await host.disconnect();
        await host.connect(signal);
      },
      () => host.withAuthorization(call, signal)
    );
  }
}

/** {@link callMcpToolResult} rendered as the text the model reads. */
export async function callMcpTool(
  host: McpCallHost,
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
  outputSchema?: Record<string, unknown>,
  options?: McpCallOptions,
  images?: ToolImageDeps
): Promise<string> {
  const result = await callMcpToolResult(host, name, args, signal, options);
  return formatCallToolResult(result, host.id, name, outputSchema, images);
}

/** `client.connect` with a start and a finish line, so a slow server start shows up beside what else ran. */
export async function connectMcpClient(
  client: { id: string; connect(signal?: AbortSignal): Promise<void> },
  signal?: AbortSignal
): Promise<void> {
  const started = performance.now();
  const finish = (outcome: string): void =>
    logRuntimeEvent("mcp", `connect ${outcome}`, {
      server: client.id,
      ms: Math.round(performance.now() - started)
    });
  logRuntimeEvent("mcp", "connect start", { server: client.id });
  try {
    await client.connect(signal);
    finish("done");
  } catch (error) {
    finish("failed");
    throw error;
  }
}
