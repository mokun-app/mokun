/**
 * MCP Apps — the two IPC-facing operations of the host, behind the
 * session-scoped methods `getMcpAppView` and `callMcpAppTool`:
 *
 *   - `resolveMcpAppView` builds the host page for one completed tool call
 *     from the stored step (binding + preserved result), the call's arguments
 *     and the `ui://` resource. The tool is never re-run.
 *   - `callMcpAppTool` serves a view's `tools/call`: only a tool of the view's
 *     own server that is app-visible, `readOnlyHint` and not destructive, and
 *     that the host's tool policy allows (settings-disabled, permission deny /
 *     ask rules). Anything else is rejected — the view has no approval dialog.
 *
 * The view's identity is the tool call id; the server is read from the stored
 * binding, never from the client.
 */
import type { StoreMessage } from "../agent/store/agent-store-types.js";
import { isRecord } from "../utils/unknown-record.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";
import {
  isAppCallableMcpTool,
  mcpToolUiResourceUri,
  preserveMcpAppToolResult,
  type McpAppBinding,
  type McpAppToolResult,
  type McpToolMetaCarrier
} from "../contracts/mcp-app-meta.js";
import { buildMcpAppHostPage } from "./mcp-app-host-page.js";
import type { McpAppResource } from "./mcp-app-resource.js";

/** What the host needs from the live MCP bridge (`McpToolBridge`). */
export interface McpAppHostBridge {
  listedTool(serverId: string, toolName: string): McpToolMetaCarrier | undefined;
  readAppResource(serverId: string, uri: string): Promise<McpAppResource>;
  callToolForApp(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>
  ): Promise<unknown>;
}

/** Host tool policy for a view-initiated call (settings + permission rules). */
export type McpAppToolPolicy = (call: {
  serverId: string;
  toolName: string;
  /** The chat the view belongs to: its project's servers and rules apply. */
  sessionId?: string;
}) => {
  allowed: boolean;
  reason?: string;
};

export interface McpAppHost {
  /** The MCP bridge of the project `sessionId` belongs to. */
  bridge: (sessionId?: string) => McpAppHostBridge | null;
  toolPolicy: McpAppToolPolicy;
}

export interface StoredMcpAppCall {
  binding: McpAppBinding;
  result: McpAppToolResult;
  toolInput: Record<string, unknown>;
}

function parseArguments(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch (error) {
    noteSuppressedError("mcp-app-view.parseArguments", error, "probe");
    return {};
  }
}

/** The stored step for `toolCallId` (full store — not the light wire projection). */
export function findStoredMcpAppCall(
  messages: readonly StoreMessage[],
  toolCallId: string
): StoredMcpAppCall | null {
  let app: StoredMcpAppCall["binding"] | null = null;
  let result: McpAppToolResult | null = null;
  let toolInput: Record<string, unknown> = {};
  for (const message of messages) {
    if (
      message.role === "tool" &&
      message.toolCallId === toolCallId &&
      message.presentation?.mcpApp
    ) {
      const { serverId, toolName, resourceUri, result: stored } = message.presentation.mcpApp;
      app = { serverId, toolName, resourceUri };
      result = preserveMcpAppToolResult(stored);
    }
    const call = message.toolCalls?.find((entry) => entry.id === toolCallId);
    if (call) toolInput = parseArguments(call.function.arguments);
  }
  return app && result ? { binding: app, result, toolInput } : null;
}

export type McpAppViewResult =
  | { success: true; html: string; prefersBorder: boolean; serverId: string; toolName: string }
  | { success: false; code: string; error: string };

export async function resolveMcpAppView(input: {
  host: McpAppHost;
  messages: readonly StoreMessage[];
  toolCallId: string;
  sessionId?: string;
  theme?: "light" | "dark";
  hostVersion?: string;
}): Promise<McpAppViewResult> {
  const stored = findStoredMcpAppCall(input.messages, input.toolCallId);
  if (!stored) {
    return { success: false, code: "not_found", error: "This step has no interactive view." };
  }
  const bridge = input.host.bridge(input.sessionId);
  if (!bridge) {
    return { success: false, code: "unavailable", error: "MCP is not running in this runtime." };
  }
  const { binding } = stored;
  try {
    const resource = await bridge.readAppResource(binding.serverId, binding.resourceUri);
    const html = buildMcpAppHostPage({
      appHtml: resource.html,
      csp: resource.csp,
      toolInput: stored.toolInput,
      toolResult: stored.result,
      theme: input.theme === "dark" ? "dark" : "light",
      toolName: binding.toolName,
      ...(input.hostVersion ? { hostVersion: input.hostVersion } : {})
    });
    return {
      success: true,
      html,
      prefersBorder: resource.prefersBorder,
      serverId: binding.serverId,
      toolName: binding.toolName
    };
  } catch (error) {
    return { success: false, code: "view_unavailable", error: unknownErrorMessage(error) };
  }
}

export type McpAppToolCallResult =
  { success: true; result: McpAppToolResult } | { success: false; code: string; error: string };

/** Serve a view's `tools/call` — same server, read-only, policy-allowed only. */
export async function callMcpAppTool(input: {
  host: McpAppHost;
  messages: readonly StoreMessage[];
  toolCallId: string;
  sessionId?: string;
  name: string;
  arguments?: unknown;
}): Promise<McpAppToolCallResult> {
  const stored = findStoredMcpAppCall(input.messages, input.toolCallId);
  if (!stored)
    return { success: false, code: "not_found", error: "This view is no longer available." };
  const bridge = input.host.bridge(input.sessionId);
  if (!bridge)
    return { success: false, code: "unavailable", error: "MCP is not running in this runtime." };
  const { serverId, resourceUri } = stored.binding;
  const tool = bridge.listedTool(serverId, input.name);
  if (!tool || !isAppCallableMcpTool(tool)) {
    return {
      success: false,
      code: "not_permitted",
      error: `A view may call only read-only tools of its own server; "${input.name}" is not one.`
    };
  }
  const boundView = mcpToolUiResourceUri(tool);
  if (boundView && boundView !== resourceUri) {
    return {
      success: false,
      code: "not_permitted",
      error: `"${input.name}" belongs to another view.`
    };
  }
  const policy = input.host.toolPolicy({
    serverId,
    toolName: input.name,
    ...(input.sessionId ? { sessionId: input.sessionId } : {})
  });
  if (!policy.allowed) {
    return {
      success: false,
      code: "denied",
      error: policy.reason ?? `"${input.name}" is not allowed.`
    };
  }
  try {
    const raw = await bridge.callToolForApp(
      serverId,
      input.name,
      isRecord(input.arguments) ? input.arguments : {}
    );
    const result = preserveMcpAppToolResult(raw);
    if (!result) {
      return {
        success: false,
        code: "result_too_large",
        error: "The tool result exceeds the view limit."
      };
    }
    return { success: true, result };
  } catch (error) {
    return { success: false, code: "call_failed", error: unknownErrorMessage(error) };
  }
}
