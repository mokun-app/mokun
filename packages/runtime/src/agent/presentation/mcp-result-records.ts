/**
 * Structure readers for MCP results and calls, shared by the step's title
 * (`mcp-step-phrases.ts`) and its expanded body (`airlock/display-detail-list.ts`):
 * the records a result lists, and a technical identifier as words. Decisions
 * come from the shape of the data (keys, nesting), never from a server's name.
 */

import { parseJsonLenient } from "../../tools/json-repair.js";
import { parseMcpRawToolName, parseMcpServerId } from "../../tools/mcp-tool-policy.js";
import { isRecord } from "../../utils/unknown-record.js";

/** Longest unbroken token shown as a value; longer ones are ids, tokens or links. @provenance cap */
const OPAQUE_TOKEN_CHARS = 40;
/** Shortest base64-like run treated as an opaque token. @provenance cap */
const BASE64_LIKE_MIN_CHARS = 20;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64_LIKE_RE = new RegExp(`^[A-Za-z0-9+/=_-]{${BASE64_LIKE_MIN_CHARS},}$`);

/** A value that identifies something to a program, not to a person. */
export function isOpaqueToken(value: string): boolean {
  const text = value.trim();
  if (UUID_RE.test(text) || BASE64_LIKE_RE.test(text)) return true;
  return !/\s/.test(text) && text.length > OPAQUE_TOKEN_CHARS;
}

/** An id-like key: `id`, `userId`, `folder_id`, `etag`. */
export function isIdentifierKey(key: string): boolean {
  return /^(?:id|uuid|guid|etag|key|token)$/i.test(key) || /(?:_id|Id|ID|_ids|Ids)$/.test(key);
}

/** Words of an identifier: snake, kebab and camel case split, trailing numeric suffixes dropped. */
export function identifierWords(identifier: string): string[] {
  const words = identifier
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_\-./:]+/)
    .filter(Boolean);
  while (words.length > 1 && /^\d+$/.test(words[words.length - 1] ?? "")) words.pop();
  return words;
}

/** "folder_count_1517" → "Folder count". */
export function humanizeIdentifier(identifier: string): string {
  const text = identifierWords(identifier).join(" ").toLowerCase();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : identifier;
}

export interface McpToolParts {
  serverId: string;
  /** The server in a person's words ("team_notes" → "Team notes"). */
  server: string;
  /** The tool's action as lowercase words, without the server's own name in front; empty when nothing is left. */
  words: string[];
}

/** A one-word id that carries its own capitals ("GitHub") is already a name; any other id is spelled out. */
function serverDisplayName(serverId: string): string {
  return /\p{Lu}/u.test(serverId) && !/[\s_\-./:]/.test(serverId)
    ? serverId
    : humanizeIdentifier(serverId);
}

/** A server id and one of its raw tool names as words; a tool often repeats its server's name, and gateways number their actions. */
export function mcpLabelParts(serverId: string, rawTool: string): McpToolParts {
  const serverWords = identifierWords(serverId).map((word) => word.toLowerCase());
  const words = identifierWords(rawTool).map((word) => word.toLowerCase());
  const leads = serverWords.length > 0 && serverWords.every((word, i) => words[i] === word);
  const action =
    leads && words.length > serverWords.length ? words.slice(serverWords.length) : words;
  return { serverId, server: serverDisplayName(serverId), words: action };
}

/**
 * The server and action of a bridged `mcp_<server>_<tool>` name, the server
 * resolved against the live ids (or `knownServerIds`) because an id may
 * contain `_`; null for a name that is not bridged.
 */
export function mcpToolParts(
  toolName: string,
  knownServerIds?: Iterable<string>
): McpToolParts | null {
  const serverId = parseMcpServerId(toolName, knownServerIds);
  if (!serverId) return null;
  return mcpLabelParts(serverId, parseMcpRawToolName(toolName, serverId) ?? "");
}

/** The JSON a result body holds (an object or array), or undefined for prose. */
export function parseMcpJson(body: string): unknown {
  const text = body.trim();
  if (!text.startsWith("{") && !text.startsWith("[")) return undefined;
  const parsed = parseJsonLenient(text, { extractFromProse: true, expectRoot: "container" });
  return parsed.ok ? parsed.value : undefined;
}

export interface ResultRows {
  rows: Record<string, unknown>[];
  /** Length of the list the rows came from. */
  total: number;
}

function recordArray(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const rows = value.filter(isRecord);
  return rows.length === value.length ? rows : undefined;
}

/** The records a result lists: a root array, its longest array-of-records value, else the record itself. */
export function resultRows(value: unknown): ResultRows | undefined {
  const root = recordArray(value);
  if (root) return { rows: root, total: root.length };
  if (!isRecord(value)) return undefined;
  const scopes = [value, ...["result", "data", "content", "value"].map((key) => value[key])];
  let best: Record<string, unknown>[] | undefined;
  for (const scope of scopes) {
    const nested = recordArray(scope);
    if (nested && nested.length > (best?.length ?? 0)) best = nested;
    if (!isRecord(scope)) continue;
    for (const entry of Object.values(scope)) {
      const rows = recordArray(entry);
      if (rows && rows.length > (best?.length ?? 0)) best = rows;
    }
  }
  return best ? { rows: best, total: best.length } : { rows: [value], total: 1 };
}

const SCHEMA_KEYS = [
  "input_schema",
  "inputSchema",
  "call_with",
  "callWith",
  "schema",
  "parameters"
];
const APP_KEYS = [
  "app",
  "app_name",
  "appName",
  "connection",
  "connection_name",
  "connectionName",
  "integration",
  "connector",
  "service",
  "server"
];

/** A row that describes a callable action: a name beside its input schema or an owning app. */
export function isActionDescriptor(row: Record<string, unknown>): boolean {
  if (typeof row.name !== "string") return false;
  if (SCHEMA_KEYS.some((key) => row[key] !== undefined)) return true;
  return typeof row.description === "string" && appName(row) !== undefined;
}

/** The app or connection a record names, as a person writes it. */
export function appName(record: Record<string, unknown> | undefined): string | undefined {
  if (!record) return undefined;
  for (const key of APP_KEYS) {
    const value = record[key];
    if (typeof value !== "string" || !value.trim() || isOpaqueToken(value)) continue;
    const text = value.trim();
    if (/\s/.test(text) || /[A-Z]/.test(text.slice(1))) return text;
    return identifierWords(text)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(" ");
  }
  return undefined;
}
