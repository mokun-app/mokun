/**
 * The one reader of foreign MCP server shapes — Claude Desktop / Claude Code /
 * Cursor `mcpServers`, VS Code `servers` objects, Cline, FastMCP, a bare server
 * object — into Mokun's `{ schemaVersion, servers: [...] }` entries.
 *
 * The runtime config loader (`validator.ts`) and the GUI server manager (paste
 * and file reads) both go through here, so a field one of them understands can
 * never be dropped by the other (e.g. an `oauth` block in an `mcpServers` file).
 */

import { isRecord } from "../utils/unknown-record.js";
import {
  DEFAULT_MCP_TIMEOUT_MS,
  type McpOAuthConfig,
  type McpServerConfig
} from "../contracts/mcp-types.js";

const OAUTH_STRING_FIELDS = ["clientId", "clientSecret", "clientMetadataUrl", "scope"] as const;

/** A normalized entry before transport validation (`validator.ts` / `assertSupportedMcpTransport`). */
export type NormalizedMcpServer = Omit<McpServerConfig, "transport"> & { transport: string };

/** The `oauth` block of a server entry, keeping only known fields. */
export function normalizeMcpOAuthConfig(value: unknown): McpOAuthConfig | undefined {
  if (!isRecord(value)) return undefined;
  const config: McpOAuthConfig = {};
  for (const field of OAUTH_STRING_FIELDS) {
    const entry = value[field];
    if (typeof entry === "string" && entry.trim()) config[field] = entry.trim();
  }
  if (value.grantType === "authorization_code" || value.grantType === "client_credentials") {
    config.grantType = value.grantType;
  }
  const callbackPort = value.callbackPort;
  if (
    typeof callbackPort === "number" &&
    Number.isInteger(callbackPort) &&
    callbackPort >= 1024 &&
    callbackPort <= 65535
  ) {
    config.callbackPort = callbackPort;
  }
  return Object.keys(config).length > 0 ? config : undefined;
}

function stringRecord(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") out[key] = entry;
  }
  return out;
}

function disabledToolList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const tools = [
    ...new Set(
      value
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean)
    )
  ];
  return tools.length > 0 ? tools : undefined;
}

function resolveTransport(srv: Record<string, unknown>): { transport: string; url?: string } {
  let url =
    typeof srv.url === "string" && srv.url
      ? srv.url
      : typeof srv.serverUrl === "string" && srv.serverUrl
        ? srv.serverUrl
        : undefined;
  const http = (kind: string): string => (kind === "http" ? "streamable-http" : kind);
  if (isRecord(srv.transport)) {
    const nested = srv.transport;
    if (typeof nested.url === "string" && nested.url) url = nested.url;
    const kind = typeof nested.type === "string" ? nested.type : "streamable-http";
    return { transport: http(kind), ...(url ? { url } : {}) };
  }
  if (typeof srv.transport === "string")
    return { transport: http(srv.transport), ...(url ? { url } : {}) };
  if (typeof srv.type === "string") return { transport: http(srv.type), ...(url ? { url } : {}) };
  return { transport: url ? "streamable-http" : "stdio", ...(url ? { url } : {}) };
}

/** What the entry itself says; `disabled: true` and `enabled: false` both mean off. */
function explicitEnabled(srv: Record<string, unknown>): boolean | undefined {
  if (srv.disabled === true || srv.enabled === false) return false;
  return srv.enabled === true ? true : undefined;
}

/** One server entry in any supported shape → a Mokun entry. */
export function normalizeMcpServerEntry(
  name: string,
  srv: Record<string, unknown>,
  defaultEnabled: boolean
): NormalizedMcpServer {
  const { transport, url } = resolveTransport(srv);
  let headers = stringRecord(srv.headers);
  for (const key of ["apiKey", "bearerToken"] as const) {
    const token = srv[key];
    if (typeof token === "string" && token) {
      headers = { ...(headers ?? {}), Authorization: `Bearer ${token}` };
    }
  }
  const env = stringRecord(srv.env);
  const args = Array.isArray(srv.args)
    ? srv.args.filter((entry): entry is string => typeof entry === "string")
    : undefined;
  const oauth = normalizeMcpOAuthConfig(srv.oauth);
  const disabledTools = disabledToolList(srv.disabledTools);
  return {
    name,
    transport,
    enabled: explicitEnabled(srv) ?? defaultEnabled,
    timeoutMs: typeof srv.timeoutMs === "number" ? srv.timeoutMs : DEFAULT_MCP_TIMEOUT_MS,
    ...(typeof srv.command === "string" && srv.command ? { command: srv.command } : {}),
    ...(args ? { args } : {}),
    ...(env ? { env } : {}),
    ...(typeof srv.cwd === "string" && srv.cwd ? { cwd: srv.cwd } : {}),
    ...(srv.startInProject === true ? { startInProject: true } : {}),
    ...(url ? { url } : {}),
    ...(headers ? { headers } : {}),
    ...(oauth ? { oauth } : {}),
    ...(disabledTools ? { disabledTools } : {})
  };
}

function entriesOf(
  servers: Record<string, unknown>,
  defaultEnabled: boolean
): NormalizedMcpServer[] {
  return Object.entries(servers)
    .filter((entry): entry is [string, Record<string, unknown>] => isRecord(entry[1]))
    .map(([name, srv]) => normalizeMcpServerEntry(name, srv, defaultEnabled));
}

/**
 * Every supported shape of an MCP JSON document → its server entries, or
 * `undefined` when the value is no recognised shape.
 */
export function normalizeMcpServers(
  parsed: unknown,
  defaultEnabled: boolean
): NormalizedMcpServer[] | undefined {
  if (Array.isArray(parsed)) {
    return parsed
      .filter(isRecord)
      .map((srv) =>
        normalizeMcpServerEntry(
          typeof srv.name === "string" ? srv.name : "unnamed",
          srv,
          defaultEnabled
        )
      );
  }
  if (!isRecord(parsed)) return undefined;
  if (isRecord(parsed.mcpServers)) return entriesOf(parsed.mcpServers, defaultEnabled);
  if (isRecord(parsed.servers)) return entriesOf(parsed.servers, defaultEnabled);
  if (Array.isArray(parsed.servers)) return normalizeMcpServers(parsed.servers, defaultEnabled);
  if (typeof parsed.name === "string") {
    return [normalizeMcpServerEntry(parsed.name, parsed, defaultEnabled)];
  }
  if (parsed.command || parsed.url || parsed.serverUrl) {
    return [normalizeMcpServerEntry("mcp-server", parsed, defaultEnabled)];
  }
  return undefined;
}

/**
 * An `mcp.json` file as stored: Mokun's own `{ schemaVersion, servers: [] }`
 * passes through untouched; a foreign `mcpServers` / `servers`-object file is
 * converted. Transport validation stays with the caller.
 */
export function readMcpConfigDocument(
  parsed: unknown
): { schemaVersion: string; servers: NormalizedMcpServer[] } | undefined {
  if (!isRecord(parsed)) return undefined;
  if (Array.isArray(parsed.servers)) {
    const { schemaVersion } = parsed;
    return {
      ...parsed,
      schemaVersion: typeof schemaVersion === "string" ? schemaVersion : "1.0.0",
      servers: parsed.servers as NormalizedMcpServer[]
    };
  }
  if (isRecord(parsed.mcpServers) || isRecord(parsed.servers)) {
    return { schemaVersion: "1.0.0", servers: normalizeMcpServers(parsed, true) ?? [] };
  }
  return undefined;
}
