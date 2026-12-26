/**
 * What an agent's permission editor offers: the connected MCP servers with
 * their tools, and the builtin tool families with the rule each maps to.
 * Nothing here is a second permission plane — every `rule` is text the
 * existing grammar (`permissions/permission-rules.ts`) reads. A server's own
 * claim about a tool (`hint`) is shown beside it and grants nothing.
 */

import { WEB_FETCH_RULE, WEB_SEARCH_RULE } from "../../permissions/permission-rules.js";
import { serverDisplay } from "./grant-label.js";
import { mcpToolLabel } from "../presentation/formatters/tool-labels-agent.js";
import { mcpToolHint, type McpToolHint } from "../../tools/mcp-tool-policy.js";
import { mcpNameSegment, parseMcpRawToolName } from "../../tools/mcp-tool-names.js";

/** What a builtin tool family may do to the world (Mokun's own effect registries, not a server's claim). */
export type AgentToolAccess = "read" | "write" | "delete";

export interface PermissionCatalogToolWire {
  /** Bridged tool name (`mcp_<server>_<tool>`). */
  name: string;
  label: string;
  /** What the server says about the tool; absent when it says nothing. Information only. */
  hint?: McpToolHint;
  /** The grant rule that allows exactly this tool. */
  rule: string;
}

export interface PermissionCatalogServerWire {
  id: string;
  label: string;
  /** False: configured but not listing tools now (the editor offers "Connect"). */
  connected: boolean;
  /** The grant rule that allows every tool of the server. */
  rule: string;
  tools: PermissionCatalogToolWire[];
}

/** What a rule of the family can be narrowed by. */
export type PermissionFamilyScope = "path" | "domain" | "command" | "none";

export interface PermissionCatalogFamilyWire {
  id:
    | "files_read"
    | "files_write"
    | "files_delete"
    | "web_search"
    | "web_fetch"
    | "browser"
    | "shell";
  access: AgentToolAccess;
  /** The rule name; a scoped rule is `<rule>(<scope>)`. */
  rule: string;
  scope: PermissionFamilyScope;
  /** Only an explicit, scoped rule is ever offered (never the bare family). */
  explicitOnly?: boolean;
}

/** Builtin families an agent can be granted, in editor order. Deletion and commands are never a default. */
export const PERMISSION_FAMILIES: readonly PermissionCatalogFamilyWire[] = [
  { id: "files_read", access: "read", rule: "Read", scope: "path" },
  { id: "files_write", access: "write", rule: "Edit", scope: "path" },
  { id: "files_delete", access: "delete", rule: "Delete", scope: "path", explicitOnly: true },
  { id: "web_search", access: "read", rule: WEB_SEARCH_RULE, scope: "none" },
  { id: "web_fetch", access: "read", rule: WEB_FETCH_RULE, scope: "domain" },
  { id: "browser", access: "write", rule: "browser", scope: "domain" },
  { id: "shell", access: "write", rule: "Bash", scope: "command", explicitOnly: true }
];

export interface PermissionCatalogTool {
  name: string;
  serverId: string;
  readOnly?: boolean;
  destructiveHint?: boolean;
}

export interface PermissionCatalogInput {
  /** Configured servers (connected or not). */
  servers: readonly string[];
  /** Tools the servers listed now. */
  tools: readonly PermissionCatalogTool[];
}

export function buildPermissionCatalog(input: PermissionCatalogInput): {
  servers: PermissionCatalogServerWire[];
  families: readonly PermissionCatalogFamilyWire[];
} {
  const ids = [...new Set([...input.servers, ...input.tools.map((tool) => tool.serverId)])];
  const servers = ids.sort().map((id): PermissionCatalogServerWire => {
    const own = input.tools.filter((tool) => tool.serverId === id);
    const segment = mcpNameSegment(id);
    return {
      id,
      label: serverDisplay(id),
      connected: own.length > 0,
      rule: `mcp__${segment}`,
      tools: own.map((tool) => {
        const raw = parseMcpRawToolName(tool.name, id) ?? tool.name;
        const hint = mcpToolHint(tool);
        return {
          name: tool.name,
          label: mcpToolLabel(id, raw),
          ...(hint ? { hint } : {}),
          rule: `mcp__${segment}__${mcpNameSegment(raw)}`
        };
      })
    };
  });
  return { servers, families: PERMISSION_FAMILIES };
}
