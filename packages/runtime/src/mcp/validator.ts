import { readFile } from "node:fs/promises";

import type {
  McpServerConfig,
  McpSourceConfig,
  McpSourceKind,
  McpValidationIssue
} from "../contracts/mcp-types.js";
import { isRecord } from "../utils/unknown-record.js";
import { normalizeMcpOAuthConfig, readMcpConfigDocument } from "./mcp-config-normalize.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

const ALLOWED_TRANSPORTS = new Set(["stdio", "sse", "streamable-http"]);

/**
 * An `sse` entry stays a readable config value so its server is listed with
 * this error instead of vanishing; nothing connects or is written with it.
 */
export const MCP_SSE_UNSUPPORTED =
  'The SSE transport is no longer supported. Set "transport" to "streamable-http" and use the server\'s Streamable HTTP URL.';

export function assertSupportedMcpTransport(transport: string | undefined): void {
  if (transport === "sse") throw new Error(MCP_SSE_UNSUPPORTED);
}

export async function readAndValidateMcpFile(input: {
  kind: McpSourceKind;
  filePath: string;
  priority: number;
  order: number;
}): Promise<{ source?: McpSourceConfig; issues: McpValidationIssue[] }> {
  const issues: McpValidationIssue[] = [];

  let parsed: unknown;
  try {
    const content = await readFile(input.filePath, "utf8");
    parsed = JSON.parse(content);
  } catch (error) {
    issues.push({
      severity: "error",
      filePath: input.filePath,
      message: unknownErrorMessage(error, "Unable to read or parse file")
    });
    return { issues };
  }
  return validateMcpConfigValue(parsed, input);
}

/** Validate an already parsed MCP config (a Claude plugin's `.mcp.json` after variable substitution). */
export function validateMcpConfigValue(
  parsed: unknown,
  input: { kind: McpSourceKind; filePath: string; priority: number; order: number }
): { source?: McpSourceConfig; issues: McpValidationIssue[] } {
  const issues: McpValidationIssue[] = [];
  const config = validateTopLevel(parsed, input.filePath, issues);
  if (config === undefined) {
    return { issues };
  }

  const validServers: McpServerConfig[] = [];
  for (const rawServer of config.servers) {
    const validated = validateServer(rawServer, input.filePath, issues);
    if (validated !== undefined) {
      validServers.push(validated);
    }
  }

  return {
    source: {
      kind: input.kind,
      filePath: input.filePath,
      priority: input.priority,
      order: input.order,
      config: {
        schemaVersion: config.schemaVersion,
        servers: validServers
      }
    },
    issues
  };
}

/** The file's own shape: each server is validated one by one afterwards. */
interface RawMcpConfig {
  schemaVersion: string;
  servers: unknown[];
}

function validateTopLevel(
  value: unknown,
  filePath: string,
  issues: McpValidationIssue[]
): RawMcpConfig | undefined {
  if (!isRecord(value)) {
    issues.push({
      severity: "error",
      filePath,
      message: "MCP config must be a JSON object"
    });
    return undefined;
  }

  // Foreign shapes (Claude Desktop / Code / Cursor `mcpServers`, VS Code
  // `servers` objects) go through the one normalizer the GUI manager uses too.
  if (!Array.isArray(value.servers)) {
    const converted = readMcpConfigDocument(value);
    if (converted) return converted;
  }

  const schemaVersion = value.schemaVersion;
  const servers = value.servers;

  if (typeof schemaVersion !== "string" || schemaVersion.length === 0) {
    issues.push({
      severity: "error",
      filePath,
      message: "schemaVersion must be a non-empty string"
    });
  }

  if (!Array.isArray(servers)) {
    issues.push({
      severity: "error",
      filePath,
      message: "servers must be an array"
    });
    return undefined;
  }

  return {
    schemaVersion: typeof schemaVersion === "string" ? schemaVersion : "1.0.0",
    servers
  };
}

function validateServer(
  value: unknown,
  filePath: string,
  issues: McpValidationIssue[]
): McpServerConfig | undefined {
  if (!isRecord(value)) {
    issues.push({
      severity: "error",
      filePath,
      message: "Each server entry must be an object"
    });
    return undefined;
  }

  const name = value.name;
  const transport = value.transport;
  const enabled = value.enabled;
  const timeoutMs = value.timeoutMs;
  const command = value.command;
  const args = value.args;
  const url = value.url;
  const env = value.env;
  const headers = value.headers;
  const cwd = value.cwd;
  const oauth = value.oauth;

  if (typeof name !== "string" || name.trim().length === 0) {
    issues.push({
      severity: "error",
      filePath,
      message: "server.name must be a non-empty string"
    });
    return undefined;
  }

  if (typeof transport !== "string" || !ALLOWED_TRANSPORTS.has(transport)) {
    issues.push({
      severity: "error",
      filePath,
      serverName: name,
      message: "server.transport must be one of stdio, sse, streamable-http"
    });
    return undefined;
  }

  if (typeof enabled !== "boolean") {
    issues.push({
      severity: "error",
      filePath,
      serverName: name,
      message: "server.enabled must be a boolean"
    });
    return undefined;
  }

  if (typeof timeoutMs !== "number" || timeoutMs < 100 || timeoutMs > 300000) {
    issues.push({
      severity: "error",
      filePath,
      serverName: name,
      message: "server.timeoutMs must be a number between 100 and 300000"
    });
    return undefined;
  }

  if (
    args !== undefined &&
    (!Array.isArray(args) || args.some((entry) => typeof entry !== "string"))
  ) {
    issues.push({
      severity: "error",
      filePath,
      serverName: name,
      message: "server.args must be an array of strings"
    });
    return undefined;
  }

  const hasCommand = typeof command === "string" && command.length > 0;
  const hasUrl = typeof url === "string" && url.length > 0;

  if (transport === "stdio") {
    if (!hasCommand || hasUrl) {
      issues.push({
        severity: "error",
        filePath,
        serverName: name,
        message: "stdio server requires command and forbids url"
      });
      return undefined;
    }
  } else if (!hasUrl || hasCommand) {
    issues.push({
      severity: "error",
      filePath,
      serverName: name,
      message: "sse/streamable-http server requires url and forbids command"
    });
    return undefined;
  }

  const disabledTools = parseDisabledTools(value.disabledTools);
  const oauthConfig = normalizeMcpOAuthConfig(oauth);

  return {
    name,
    transport: transport as McpServerConfig["transport"],
    enabled,
    timeoutMs,
    ...(hasCommand ? { command } : {}),
    ...(args ? { args: args as string[] } : {}),
    ...(hasUrl ? { url } : {}),
    ...(env && typeof env === "object" && !Array.isArray(env)
      ? { env: env as Record<string, string> }
      : {}),
    ...(headers && typeof headers === "object" && !Array.isArray(headers)
      ? { headers: headers as Record<string, string> }
      : {}),
    ...(typeof cwd === "string" && cwd.length > 0 ? { cwd } : {}),
    ...(value.startInProject === true ? { startInProject: true } : {}),
    ...(oauthConfig ? { oauth: oauthConfig } : {}),
    ...(disabledTools ? { disabledTools } : {})
  };
}

function parseDisabledTools(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names = [
    ...new Set(
      value
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean)
    )
  ];
  return names.length > 0 ? names : undefined;
}
