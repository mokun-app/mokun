import type { Tool } from "@modelcontextprotocol/client";

import type { BridgedTool } from "./mcp-bridged-tool.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  OAuthAuthorizationIncompleteError,
  OAuthSignInRequiredError,
  type McpSignInReason
} from "../provider/oauth/oauth-provider.js";

/**
 * MCP servers sometimes ship multi-KB tool descriptions. They are injected
 * into every prompt, so cap them — deterministically, to keep the rendered
 * tool schema byte-stable for the KV cache.
 * @provenance cap
 */
const MCP_DESCRIPTION_MAX_CHARS = 700;

export function capDescription(description: string): string {
  if (description.length <= MCP_DESCRIPTION_MAX_CHARS) return description;
  return `${description.slice(0, MCP_DESCRIPTION_MAX_CHARS)}…`;
}

export function listedToolOutputSchema(tool: Tool): Record<string, unknown> | undefined {
  const schema = (tool as { outputSchema?: unknown }).outputSchema;
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return undefined;
  return schema as Record<string, unknown>;
}

/**
 * Two servers (or a server's real `read_resource` tool and its synthetic one)
 * can bridge to the same function name, and a request with a duplicate name
 * is rejected whole. The first claim keeps the name; the later tool is dropped.
 */
export function claimToolName(taken: Set<string>, tool: BridgedTool): boolean {
  if (taken.has(tool.name)) {
    console.warn(
      `[mcp] ${tool.serverId}: tool name ${tool.name} is already bridged by another tool — dropped`
    );
    return false;
  }
  taken.add(tool.name);
  return true;
}

export function parseToolArgs(args: string, toolName: string): Record<string, unknown> {
  if (!args || args.trim().length === 0) return {};
  try {
    const parsed: unknown = JSON.parse(args);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    throw new Error(`Invalid JSON arguments for tool ${toolName}`);
  }
}

/**
 * Prompt arguments must be a flat string map. Local models often JSON-stringify
 * the object, so accept both the object and its stringified form, coercing
 * every value to a string.
 */
export function coercePromptArgs(value: unknown): Record<string, string> | undefined {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch (error) {
      noteSuppressedError("mcp-tool-bridge-helpers.coercePromptArgs", error, "probe");
      return undefined;
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    out[key] = typeof val === "string" ? val : JSON.stringify(val);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function isSoftMcpFailure(output: string): boolean {
  try {
    const parsed = JSON.parse(output) as { success?: unknown; code?: unknown };
    return parsed?.success === false;
  } catch (error) {
    noteSuppressedError("mcp-tool-bridge-helpers.isSoftMcpFailure", error, "probe");
    return false;
  }
}

/** The failure, or one it wraps, is a browser sign-in the user did not finish. */
export function isAuthorizationIncomplete(error: unknown): boolean {
  for (let current = error, depth = 0; current && depth < 4; depth++) {
    if (current instanceof OAuthAuthorizationIncompleteError) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Why the stored sign-in cannot be used, when the failure (or one it wraps) says so. */
export function signInReasonOf(error: unknown): McpSignInReason | undefined {
  for (let current = error, depth = 0; current && depth < 4; depth++) {
    if (current instanceof OAuthSignInRequiredError) return current.reason;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}
