import { isRecord } from "./is-record.js";

/** The view a completed MCP tool step carries; the page comes from `getMcpAppView`. */
export interface McpAppBindingView {
  serverId: string;
  toolName: string;
  resourceUri: string;
}

export function readMcpAppBinding(value: unknown): McpAppBindingView | undefined {
  if (!isRecord(value)) return undefined;
  const { serverId, toolName, resourceUri } = value;
  if (typeof serverId !== "string" || typeof toolName !== "string") return undefined;
  if (typeof resourceUri !== "string" || !resourceUri.startsWith("ui://")) return undefined;
  return { serverId, toolName, resourceUri };
}
