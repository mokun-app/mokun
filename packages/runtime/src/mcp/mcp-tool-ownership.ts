/**
 * Permission facts the live MCP bridge owns, looked up by bridged tool name.
 *
 * Bridged names are `mcp_<server>_<tool>` and server ids may contain `_`, so
 * the owning server and the read-only declaration come from the bridge's own
 * tool list (`BridgedTool.serverId` / `readOnly`) — never from splitting the
 * name. Read-only is the rule read-only sub-agents use: MCP `readOnlyHint`, or
 * a host-declared read-only server. A tool the bridge does not list (circuit
 * open, server gone) has no owner and is not read-only — fail closed.
 */

import type { BridgedTool } from "./mcp-bridged-tool.js";

export type McpOwnedTool = Pick<BridgedTool, "name" | "serverId" | "readOnly"> &
  Partial<
    Pick<BridgedTool, "destructiveHint" | "openWorldHint" | "title" | "description" | "parameters">
  >;

/**
 * What the owning server declared about a bridged tool, for the approval
 * dialog: its annotations (absent = not declared) and its input schema.
 */
export interface McpToolFacts {
  serverId: string;
  readOnly: boolean;
  destructive: boolean;
  /** `openWorldHint` as declared; undefined when the server says nothing. */
  openWorld: boolean | undefined;
  title: string | undefined;
  description: string;
  inputSchema: Record<string, unknown> | undefined;
}

export interface McpToolOwnership {
  /** Server that owns a bridged tool, for server-wide permission rules (`mcp__github`). */
  serverIdOf: (toolName: string) => string | undefined;
  /** Whether the owning server declared the tool read-only (plan mode allows it). */
  isReadOnly: (toolName: string) => boolean;
  /** The server's declarations of a tool it lists; undefined for a tool no server lists. */
  factsOf: (toolName: string) => McpToolFacts | undefined;
}

function factsOfTool(tool: McpOwnedTool): McpToolFacts {
  return {
    serverId: tool.serverId,
    readOnly: tool.readOnly === true,
    destructive: tool.destructiveHint === true,
    openWorld: tool.openWorldHint,
    title: tool.title,
    description: tool.description ?? "",
    inputSchema: tool.parameters
  };
}

/**
 * `getTools` is read per lookup: the live list is replaced (never mutated in
 * place) when servers connect or drop, so each list is indexed once.
 */
export function createMcpToolOwnership(getTools: () => readonly McpOwnedTool[]): McpToolOwnership {
  const indexes = new WeakMap<readonly McpOwnedTool[], Map<string, McpOwnedTool>>();
  const lookup = (toolName: string): McpOwnedTool | undefined => {
    if (!toolName.startsWith("mcp_")) return undefined;
    const tools = getTools();
    let index = indexes.get(tools);
    if (!index) {
      index = new Map(tools.map((tool) => [tool.name, tool]));
      indexes.set(tools, index);
    }
    return index.get(toolName);
  };
  return {
    serverIdOf: (toolName) => lookup(toolName)?.serverId,
    isReadOnly: (toolName) => lookup(toolName)?.readOnly === true,
    factsOf: (toolName) => {
      const tool = lookup(toolName);
      return tool ? factsOfTool(tool) : undefined;
    }
  };
}
