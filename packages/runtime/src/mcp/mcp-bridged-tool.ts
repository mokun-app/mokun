/** A tool an MCP server listed, as the bridge hands it to the agent. */

import type { Tool } from "@modelcontextprotocol/client";

import { sanitizeServerDeclaredText } from "../agent/provenance/hidden-text-sanitizer.js";
import { mcpDescriptionPrefix } from "../contracts/mcp-types.js";
import { mcpToolUiResourceUri } from "../contracts/mcp-app-meta.js";
import { type McpToolAnnotations } from "../tools/mcp-tool-policy.js";
import { bridgedMcpToolName } from "../tools/mcp-tool-names.js";
import type { HttpMcpClient, StdioMcpClient } from "./mcp-client.js";
import { capDescription, listedToolOutputSchema } from "./mcp-tool-bridge-helpers.js";
import { sanitizeSchemaText } from "./mcp-tool-declaration.js";

/** One MCP prompt template, offered to the user as a slash command. */
export interface McpPromptCommand {
  server: string;
  name: string;
  description?: string;
  /** Argument names in declaration order (positional slash arguments map onto these). */
  arguments: string[];
}

export interface BridgedTool {
  name: string;
  serverId: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (args: string) => Promise<string>;
  /** MCP `readOnlyHint`, or the server is host-declared read-only. */
  readOnly?: boolean;
  /** The server declared `destructiveHint: true`. */
  destructiveHint?: boolean;
  /** The server's `openWorldHint`, only when it declared one: whether the tool acts beyond its own system. */
  openWorldHint?: boolean;
  /** The tool's display name its server declared (`title`, else `annotations.title`). */
  title?: string;
  outputSchema?: Record<string, unknown>;
}

/** `run` makes the call behind the tool's `execute`; the listing fixes everything else. */
export function bridgedToolOf(
  client: StdioMcpClient | HttpMcpClient,
  tool: Tool,
  run: (
    bridgedName: string,
    args: string,
    outputSchema: Record<string, unknown> | undefined,
    uiResourceUri: string | undefined,
    replaySafe: boolean
  ) => Promise<string>
): BridgedTool {
  const bridgedName = bridgedMcpToolName(client.id, tool.name);
  const annotations = tool.annotations as McpToolAnnotations | undefined;
  const readOnly = client.readOnly || annotations?.readOnlyHint === true;
  // A lost connection may have run the call; only a call that cannot
  // do harm twice is replayed on the new one.
  const replaySafe = readOnly || annotations?.idempotentHint === true;
  const outputSchema = listedToolOutputSchema(tool);
  const uiResourceUri = mcpToolUiResourceUri(tool) ?? undefined;
  const title = sanitizeServerDeclaredText(tool.title ?? annotations?.title ?? "").trim();
  return {
    name: bridgedName,
    serverId: client.id,
    description: capDescription(
      `${mcpDescriptionPrefix(client.id)}${sanitizeServerDeclaredText(tool.description ?? "")}`
    ),
    parameters: sanitizeSchemaText(tool.inputSchema) as Record<string, unknown>,
    execute: async (args: string) =>
      run(bridgedName, args, outputSchema, uiResourceUri, replaySafe),
    ...(readOnly ? { readOnly: true } : {}),
    ...(annotations?.destructiveHint === true ? { destructiveHint: true } : {}),
    ...(typeof annotations?.openWorldHint === "boolean"
      ? { openWorldHint: annotations.openWorldHint }
      : {}),
    ...(title ? { title } : {}),
    ...(outputSchema ? { outputSchema } : {})
  };
}
