import { formatMcpSdkCallResult } from "./mcp-result.js";
import type { ToolProgressSink } from "../display-catalog/tool-progress.js";
import type { ToolImageDeps } from "../tools/tool-result-vision.js";

export type RequestOptions = {
  timeout?: number;
  signal?: AbortSignal;
  onprogress?: (update: McpProgress) => void;
  resetTimeoutOnProgress?: boolean;
  maxTotalTimeout?: number;
};

export function requestOptions(
  timeout: number,
  signal?: AbortSignal,
  progress?: ToolProgressSink | null
): RequestOptions {
  return {
    timeout,
    ...(signal ? { signal } : {}),
    // Ask for `notifications/progress` only while a rail step can show them.
    ...(progress ? { onprogress: progressToRail(progress) } : {})
  };
}

/**
 * A `tools/call`: progress is always asked for, because each update proves the
 * job alive and restarts `timeout`; `liveCeilingMs` bounds the whole call.
 */
export function callRequestOptions(
  timeout: number,
  liveCeilingMs: number,
  signal?: AbortSignal,
  progress?: ToolProgressSink | null
): RequestOptions {
  return {
    timeout,
    ...(signal ? { signal } : {}),
    onprogress: progress ? progressToRail(progress) : () => undefined,
    resetTimeoutOnProgress: true,
    maxTotalTimeout: liveCeilingMs
  };
}

function progressToRail(progress: ToolProgressSink): (update: McpProgress) => void {
  return (update) => {
    const activity = mcpProgressActivity(update);
    if (activity) progress({ activity });
  };
}

interface McpProgress {
  progress: number;
  total?: number | undefined;
  message?: string | undefined;
}

/** Rail line for an MCP progress notification: the server's message plus its count. */
export function mcpProgressActivity(update: McpProgress): string | null {
  const message = update.message?.trim() ?? "";
  const count =
    typeof update.total === "number" && update.total > 0
      ? `${update.progress} of ${update.total}`
      : "";
  if (message && count) return `${message} (${count})`;
  return message || (count ? `Step ${count}` : null);
}

export function formatCallToolResult(
  result: unknown,
  serverId: string,
  toolName: string,
  outputSchema?: Record<string, unknown>,
  images?: ToolImageDeps
): Promise<string> {
  const record = result && typeof result === "object" ? (result as Record<string, unknown>) : {};
  return formatMcpSdkCallResult(
    {
      ...(Array.isArray(record.content) ? { content: record.content } : {}),
      ...(record.isError === true ? { isError: true } : {}),
      ...("structuredContent" in record ? { structuredContent: record.structuredContent } : {})
    },
    {
      serverId,
      toolName,
      ...(outputSchema ? { outputSchema } : {}),
      ...(images ? { images } : {})
    }
  );
}
