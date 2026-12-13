/**
 * MCP Apps (`io.modelcontextprotocol/ui`) — the declarative half: what a
 * server's tool and resource `_meta.ui` say, read once and validated here.
 *
 * - A tool binds a view with `_meta.ui.resourceUri` (`ui://…`; legacy flat key
 *   `_meta["ui/resourceUri"]`).
 * - `_meta.ui.visibility` (`"model"` / `"app"`, default both) decides who may
 *   see the tool. App-only tools never reach the model's tool block: the
 *   bridge drops them when it lists a server (deterministic, not per turn —
 *   the schema block stays byte-stable) and keeps them for the view's own
 *   `tools/call`.
 * - A view may call only a tool of its own server that is app-visible,
 *   `readOnlyHint: true` and not `destructiveHint` (`isAppCallableMcpTool`).
 *
 * Host page, CSP and the view IPC live in `mcp-app-host-page.ts` /
 * `mcp-app-view.ts`; the CSP string itself in `artifact-network-policy.ts`.
 */
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export const MCP_APP_EXTENSION = "io.modelcontextprotocol/ui";
export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";
/** MCP Apps protocol revision the host page answers `ui/initialize` with. */
export const MCP_APP_PROTOCOL_VERSION = "2026-01-26";
/** One view document (HTML) — larger resources fall back to the text result. */
export const MCP_APP_MAX_RESOURCE_BYTES = 512 * 1024; // @provenance cap
/** One preserved tool result handed to a view (and one view-initiated result). */
export const MCP_APP_MAX_RESULT_BYTES = 1024 * 1024; // @provenance cap
const MAX_RESOURCE_URI_CHARS = 2_048; // @provenance cap

export type McpToolAudience = "model" | "app";

/** The view a completed tool call carries to the GUI (never model history). */
export interface McpAppBinding {
  serverId: string;
  /** Server-native tool name (not the bridged `mcp_<server>_<tool>` id). */
  toolName: string;
  resourceUri: string;
}

/** The preserved `CallToolResult` the view receives as `ui/notifications/tool-result`. */
export interface McpAppToolResult {
  content: Array<Record<string, unknown>>;
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
  isError?: boolean;
}

/** Tool-ish shape: an SDK `Tool` or anything carrying `_meta` / `annotations`. */
export interface McpToolMetaCarrier {
  _meta?: unknown;
  annotations?: unknown;
}

function uiMeta(meta: unknown): Record<string, unknown> {
  if (!isRecord(meta)) return {};
  return isRecord(meta.ui) ? meta.ui : {};
}

/** The `ui://` resource a tool binds, or null (absent or malformed). */
export function mcpToolUiResourceUri(tool: McpToolMetaCarrier): string | null {
  const meta = isRecord(tool._meta) ? tool._meta : {};
  const nested = uiMeta(meta).resourceUri;
  const legacy = meta["ui/resourceUri"];
  const uri = typeof nested === "string" ? nested : typeof legacy === "string" ? legacy : null;
  if (!uri || !uri.startsWith("ui://") || uri.length > MAX_RESOURCE_URI_CHARS) return null;
  return uri;
}

/**
 * Whether `audience` may see the tool. No `visibility` = both. A malformed
 * declaration keeps the tool where it was before MCP Apps (model-visible)
 * and out of the view's reach.
 */
export function mcpToolVisibleTo(tool: McpToolMetaCarrier, audience: McpToolAudience): boolean {
  const visibility = uiMeta(tool._meta).visibility;
  if (visibility === undefined) return true;
  if (!Array.isArray(visibility)) return audience === "model";
  return visibility.includes(audience);
}

/**
 * The one predicate for "may this listed MCP tool enter a model tool block".
 * Every model-facing MCP surface (bridge listing, capability search) uses it.
 */
export function isModelVisibleMcpTool(tool: McpToolMetaCarrier): boolean {
  return mcpToolVisibleTo(tool, "model");
}

/** A view-initiated `tools/call` target: app-visible, read-only, not destructive. */
export function isAppCallableMcpTool(tool: McpToolMetaCarrier): boolean {
  if (!mcpToolVisibleTo(tool, "app")) return false;
  const annotations = isRecord(tool.annotations) ? tool.annotations : {};
  return annotations.readOnlyHint === true && annotations.destructiveHint !== true;
}

function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

/**
 * The bounded copy of a `CallToolResult` a view may receive, or null when it is
 * unusable (no content array, over the size limit, not serializable). Null
 * means the step shows the text result only.
 */
export function preserveMcpAppToolResult(result: unknown): McpAppToolResult | null {
  if (!isRecord(result) || !Array.isArray(result.content)) return null;
  const content = result.content.filter(isRecord);
  if (content.length !== result.content.length) return null;
  const preserved: McpAppToolResult = {
    content,
    ...(isRecord(result.structuredContent) ? { structuredContent: result.structuredContent } : {}),
    ...(isRecord(result._meta) ? { _meta: result._meta } : {}),
    ...(result.isError === true ? { isError: true } : {})
  };
  let json: string;
  try {
    json = JSON.stringify(preserved);
  } catch (error) {
    noteSuppressedError("mcp-app-meta.preserveMcpAppToolResult", error, "probe");
    return null;
  }
  return utf8Bytes(json) <= MCP_APP_MAX_RESULT_BYTES ? preserved : null;
}

/** Validated binding + preserved result as it rides the GUI channel. */
export interface McpAppChannel extends McpAppBinding {
  result: McpAppToolResult;
}

/** Narrow an untrusted channel record (dual-channel trailer, stored presentation). */
export function parseMcpAppChannel(value: unknown): McpAppChannel | null {
  if (!isRecord(value)) return null;
  const { serverId, toolName, resourceUri } = value;
  if (typeof serverId !== "string" || !serverId) return null;
  if (typeof toolName !== "string" || !toolName) return null;
  if (
    typeof resourceUri !== "string" ||
    !mcpToolUiResourceUri({ _meta: { ui: { resourceUri } } })
  ) {
    return null;
  }
  const result = preserveMcpAppToolResult(value.result);
  if (!result) return null;
  return { serverId, toolName, resourceUri, result };
}
