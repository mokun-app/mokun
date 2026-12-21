/**
 * `search_mcp_tools` ranking — the discovery half of the hybrid MCP route
 * (`resolveMcpServerRoute` in `mcp-tool-policy.ts`).
 *
 * Candidates are the live bridged tools of enabled servers (the bridge's own
 * `tools/list`, refreshed on `listChanged` / reload — no extra network call
 * here) plus Mokun's connector catalog for services the user has not
 * connected yet. Ranking is deterministic lexical scoring (IDF-weighted token
 * overlap over name / server / description): the same query over the same
 * tool list always returns the same bytes, so a repeated search is a
 * byte-identical tool result. No embeddings in the ranking path.
 *
 * Settings-disabled servers and tools are not candidates at all: they are
 * indistinguishable from tools that never existed. Chat builtins the user
 * switched off are the opposite: deferred, not forbidden — they are candidates
 * under their own bare name (an MCP match is always `server/tool`), with their
 * whole description, also once a chat loaded them.
 */

import { createHash } from "node:crypto";

import { mcpDescriptionPrefix } from "../mcp/types.js";
import type { McpConnectorCatalogEntry } from "../mcp/connector-catalog.js";
import { canonicalJson } from "../utils/canonical-json.js";
import { chatToolGroupLabels } from "./chat-tool-groups.js";
import {
  foldForMatch,
  latinEquivalentCutIndex,
  latinEquivalentLength,
  segmentWords
} from "../utils/text-segmentation.js";
import {
  isMcpToolDisabled,
  parseMcpServerId,
  resolveMcpServerRoute,
  type McpServerRoute
} from "./mcp-tool-policy.js";

/** A live bridged MCP tool, as the controller holds it (`AgentControllerDeps.mcpTools`). */
export interface McpCapabilityTool {
  name: string;
  serverId?: string;
  description?: string;
  parameters?: Record<string, unknown>;
  readOnly?: boolean;
  execute: (args: string) => Promise<string>;
}

export type McpCapabilityStatus = "ready" | "needs_connection" | "needs_auth" | "unavailable";

/** Everything search and call read — a snapshot of the controller's live MCP state. */
export interface McpCapabilityState {
  tools: readonly McpCapabilityTool[];
  /** Settings-disabled servers — never candidates. */
  disabledServerIds: ReadonlySet<string>;
  /** Settings-disabled raw tool names per server — never candidates. */
  disabledToolsByServer: Map<string, Set<string>>;
  /** Down / circuit-open servers. */
  unavailableServerIds: ReadonlySet<string>;
  /** Servers enabled in MCP settings (configured), connected or not. */
  configuredServerIds: ReadonlySet<string>;
  /** Servers pinned onto the wire (`resolvePinnedMcpServerIds`). */
  pinnedServerIds: ReadonlySet<string>;
  /** Tool names on the wire this request (builtins and bridged MCP tools). */
  wireToolNames: ReadonlySet<string>;
  /** The connector catalog (`MCP_CONNECTOR_CATALOG`). */
  connectors: readonly McpConnectorCatalogEntry[];
  /** Configured servers that broke on their own, with the last connect error (already redacted). */
  failedServers?: ReadonlyArray<{ server: string; error: string }>;
  /** Chat builtins kept off the wire: the default pool and what the user switched off (Settings › Active tools). */
  switchedOffBuiltins?: readonly McpCapabilityTool[];
}

export interface McpFailedServer {
  server: string;
  status: "unavailable";
  error: string;
}

/**
 * Enabled, configured servers that have no live tools because they failed —
 * the reason a search cannot find them. Servers waiting for the user's
 * sign-in or approval are not failures and never appear here.
 */
export function listFailedMcpServers(state: McpCapabilityState): McpFailedServer[] {
  const live = new Set(listCapabilityTools(state).map((entry) => entry.serverId));
  const seen = new Set<string>();
  const failed: McpFailedServer[] = [];
  for (const { server, error } of state.failedServers ?? []) {
    if (seen.has(server) || live.has(server)) continue;
    if (state.disabledServerIds.has(server) || !state.configuredServerIds.has(server)) continue;
    seen.add(server);
    failed.push({ server, status: "unavailable", error });
  }
  return failed.sort((a, b) => a.server.localeCompare(b.server));
}

export interface McpCapabilityMatch {
  /** `server/tool` for a tool; the connector name for a connector. */
  name: string;
  kind: "tool" | "connector";
  server: string;
  description: string;
  status: McpCapabilityStatus;
  /** Tool matches: how to call it (`native` = its own `mcp_*` schema). */
  route?: McpServerRoute;
  inputSchema?: Record<string, unknown>;
  schemaDigest?: string;
  readOnly?: boolean;
  hint: string;
}

/** Live tool resolved to its owning server and server-native name. */
export interface ResolvedMcpTool {
  tool: McpCapabilityTool;
  serverId: string;
  rawName: string;
  qualifiedName: string;
  route: McpServerRoute;
  /** A deferred chat builtin: no server, its bare name is the match name. */
  builtin?: true;
}

export const SEARCH_MCP_TOOLS_DEFAULT_LIMIT = 6;
export const SEARCH_MCP_TOOLS_MAX_LIMIT = 12; // @provenance cap
const DESCRIPTION_MAX_CHARS = 300;
const MIN_PREFIX_CHARS = 4;

/** `sha256` of the canonical schema, first 16 hex chars — short enough for a local model to copy. */
export function mcpSchemaDigest(schema: Record<string, unknown> | undefined): string {
  return createHash("sha256")
    .update(canonicalJson(schema ?? {}))
    .digest("hex")
    .slice(0, 16);
}

/**
 * Folded ICU words of `value`, any script. Identifiers split on `_`, `-` and
 * camelCase boundaries; no stemming — a plural still reaches its singular
 * through the prefix match in `fieldScore`.
 */
export function tokenizeCapabilityText(value: string): string[] {
  return segmentWords(
    foldForMatch(value.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")).replace(/_/g, " ")
  );
}

function stripServerPrefix(description: string, serverId: string): string {
  const prefix = mcpDescriptionPrefix(serverId);
  return description.startsWith(prefix) ? description.slice(prefix.length) : description;
}

function capText(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const cut = latinEquivalentCutIndex(trimmed, DESCRIPTION_MAX_CHARS);
  return cut >= trimmed.length ? trimmed : `${trimmed.slice(0, cut)}…`;
}

/**
 * Every enabled live tool with its owner and route. Owner comes from the
 * bridge's `serverId` (server ids may contain `_`), falling back to the name.
 */
export function listCapabilityTools(state: McpCapabilityState): ResolvedMcpTool[] {
  const counts = new Map<string, number>();
  const owned: Array<{ tool: McpCapabilityTool; serverId: string }> = [];
  for (const tool of state.tools) {
    const serverId = tool.serverId ?? parseMcpServerId(tool.name);
    if (!serverId || state.disabledServerIds.has(serverId)) continue;
    if (isMcpToolDisabled(tool, state.disabledToolsByServer)) continue;
    owned.push({ tool, serverId });
    counts.set(serverId, (counts.get(serverId) ?? 0) + 1);
  }
  const mcp = owned.map(({ tool, serverId }): ResolvedMcpTool => {
    const rawName = tool.name.startsWith(`mcp_${serverId}_`)
      ? tool.name.slice(`mcp_${serverId}_`.length)
      : tool.name;
    return {
      tool,
      serverId,
      rawName,
      qualifiedName: `${serverId}/${rawName}`,
      route: resolveMcpServerRoute({
        toolCount: counts.get(serverId) ?? 0,
        pinned: state.pinnedServerIds.has(serverId)
      })
    };
  });
  const builtins = (state.switchedOffBuiltins ?? []).map((tool): ResolvedMcpTool => ({
    tool,
    serverId: "",
    rawName: tool.name,
    qualifiedName: tool.name,
    route: "call",
    builtin: true
  }));
  return [...mcp, ...builtins];
}

/** Accepts `server/tool` (search output) or the bridged `mcp_<server>_<tool>` name. */
export function findCapabilityTool(
  state: McpCapabilityState,
  requested: string
): ResolvedMcpTool | undefined {
  const name = requested.trim();
  if (!name) return undefined;
  return listCapabilityTools(state).find(
    (entry) => entry.qualifiedName === name || entry.tool.name === name
  );
}

/** Catalog connector named by `linear`, `Linear` or `linear/<tool>` — enabled-or-absent only. */
export function findCapabilityConnector(
  state: McpCapabilityState,
  requested: string
): McpConnectorCatalogEntry | undefined {
  const head = (requested.split("/")[0] ?? "").trim().toLowerCase();
  if (!head) return undefined;
  return state.connectors.find(
    (entry) =>
      !state.disabledServerIds.has(entry.name) &&
      (entry.name.toLowerCase() === head || entry.id.toLowerCase() === head)
  );
}

export function connectorStatus(
  state: McpCapabilityState,
  connector: McpConnectorCatalogEntry,
  tools: readonly ResolvedMcpTool[]
): McpCapabilityStatus {
  if (tools.some((entry) => entry.serverId === connector.name)) {
    return state.unavailableServerIds.has(connector.name) ? "unavailable" : "ready";
  }
  if (!state.configuredServerIds.has(connector.name)) return "needs_connection";
  return state.unavailableServerIds.has(connector.name) ? "unavailable" : "needs_auth";
}

interface Candidate {
  match: McpCapabilityMatch;
  fields: Array<{ tokens: string[]; weight: number }>;
  /** A ready tool reached through `call_mcp_tool`: the model needs its inputSchema to call it. */
  callable?: true;
}

function toolHint(entry: ResolvedMcpTool, state: McpCapabilityState): string {
  if (entry.builtin) {
    return state.wireToolNames.has(entry.tool.name)
      ? `A Mokun tool offered in this chat: call \`${entry.tool.name}\` directly (call_mcp_tool with this name works too).`
      : `A Mokun tool kept off the tool list until needed. Call call_mcp_tool with name "${entry.qualifiedName}" and arguments matching inputSchema.`;
  }
  if (state.unavailableServerIds.has(entry.serverId)) {
    return `Server ${entry.serverId} is unreachable right now; tell the user.`;
  }
  return state.wireToolNames.has(entry.tool.name)
    ? `Already loaded: call \`${entry.tool.name}\` directly.`
    : `Call call_mcp_tool with name "${entry.qualifiedName}" and arguments matching inputSchema.`;
}

function connectorHint(connector: McpConnectorCatalogEntry, status: McpCapabilityStatus): string {
  if (status === "needs_connection") {
    return `Not connected. Call call_mcp_tool with name "${connector.name}" to ask the user to connect ${connector.title}.`;
  }
  if (status === "needs_auth") {
    return `${connector.title} is added but not signed in; the user finishes sign-in under Connectors.`;
  }
  return `${connector.title} is unreachable right now; tell the user.`;
}

function buildCandidates(state: McpCapabilityState): Candidate[] {
  const tools = listCapabilityTools(state);
  const candidates: Candidate[] = tools.map((entry) => {
    // Mokun's own contract (block types, fields) lives in the description: never cut it.
    const description = entry.builtin
      ? (entry.tool.description ?? "")
      : capText(stripServerPrefix(entry.tool.description ?? "", entry.serverId));
    const status: McpCapabilityStatus = state.unavailableServerIds.has(entry.serverId)
      ? "unavailable"
      : "ready";
    const callable = status === "ready" && !state.wireToolNames.has(entry.tool.name);
    return {
      ...(callable ? { callable: true as const } : {}),
      match: {
        name: entry.qualifiedName,
        kind: "tool",
        server: entry.builtin ? "mokun" : entry.serverId,
        description,
        status,
        route: entry.route,
        ...(entry.tool.parameters ? { inputSchema: entry.tool.parameters } : {}),
        schemaDigest: mcpSchemaDigest(entry.tool.parameters),
        ...(entry.tool.readOnly ? { readOnly: true } : {}),
        hint: toolHint(entry, state)
      },
      fields: [
        { tokens: tokenizeCapabilityText(entry.rawName), weight: 3 },
        { tokens: tokenizeCapabilityText(entry.serverId), weight: 2 },
        // A deferred builtin is also found by its capability's product name: the
        // wire card says `.pptx`, the user and the model say PowerPoint.
        ...(entry.builtin
          ? [
              {
                tokens: tokenizeCapabilityText(chatToolGroupLabels(entry.rawName).join(" ")),
                weight: 2
              }
            ]
          : []),
        { tokens: tokenizeCapabilityText(description), weight: 1 }
      ]
    };
  });
  for (const connector of state.connectors) {
    if (state.disabledServerIds.has(connector.name)) continue;
    const status = connectorStatus(state, connector, tools);
    // A connected connector is represented by its tools.
    if (status === "ready") continue;
    candidates.push({
      match: {
        name: connector.name,
        kind: "connector",
        server: connector.name,
        description: capText(`${connector.title} — ${connector.subtitle}`),
        status,
        hint: connectorHint(connector, status)
      },
      fields: [
        { tokens: tokenizeCapabilityText(`${connector.name} ${connector.title}`), weight: 3 },
        { tokens: tokenizeCapabilityText(connector.vendor), weight: 2 },
        { tokens: tokenizeCapabilityText(connector.subtitle), weight: 1 }
      ]
    });
  }
  return candidates;
}

/** The ranking index for one live tool list — rebuilt only when the list object is replaced. */
const indexCache = new WeakMap<object, { key: string; candidates: Candidate[] }>();

function stateKey(state: McpCapabilityState): string {
  const sorted = (set: ReadonlySet<string>) => [...set].sort().join(",");
  return [
    sorted(state.disabledServerIds),
    [...state.disabledToolsByServer.entries()]
      .map(([server, names]) => `${server}:${[...names].sort().join("+")}`)
      .sort()
      .join(","),
    sorted(state.unavailableServerIds),
    sorted(state.configuredServerIds),
    sorted(state.pinnedServerIds),
    sorted(state.wireToolNames),
    (state.switchedOffBuiltins ?? []).map((tool) => tool.name).join(","),
    state.connectors.length
  ].join("|");
}

function cachedCandidates(state: McpCapabilityState): Candidate[] {
  const key = stateKey(state);
  const hit = indexCache.get(state.tools);
  if (hit && hit.key === key) return hit.candidates;
  const candidates = buildCandidates(state);
  indexCache.set(state.tools, { key, candidates });
  return candidates;
}

function fieldScore(queryToken: string, tokens: readonly string[]): number {
  if (tokens.includes(queryToken)) return 1;
  if (latinEquivalentLength(queryToken) < MIN_PREFIX_CHARS) return 0;
  return tokens.some(
    (token) =>
      latinEquivalentLength(token) >= MIN_PREFIX_CHARS &&
      (token.startsWith(queryToken) || queryToken.startsWith(token))
  )
    ? 0.5
    : 0;
}

/** Deterministic ranked matches for a free-text query. Ties: tools first, then name order. */
export function searchMcpCapabilities(
  state: McpCapabilityState,
  query: string,
  limit = SEARCH_MCP_TOOLS_DEFAULT_LIMIT
): McpCapabilityMatch[] {
  const queryTokens = [...new Set(tokenizeCapabilityText(query))];
  if (queryTokens.length === 0) return [];
  const candidates = cachedCandidates(state);
  const documentFrequency = new Map<string, number>();
  for (const token of queryTokens) {
    documentFrequency.set(
      token,
      candidates.filter((candidate) =>
        candidate.fields.some((field) => fieldScore(token, field.tokens) > 0)
      ).length
    );
  }
  const total = candidates.length;
  const exact = foldForMatch(query.trim());
  const scored = candidates
    .map((candidate) => {
      let score = 0;
      for (const token of queryTokens) {
        const idf = Math.log(1 + total / (1 + (documentFrequency.get(token) ?? 0)));
        let best = 0;
        for (const field of candidate.fields) {
          best = Math.max(best, fieldScore(token, field.tokens) * field.weight);
        }
        score += best * idf;
      }
      if (foldForMatch(candidate.match.name) === exact) score += 10;
      return { candidate, score: Math.round(score * 1e6) / 1e6 };
    })
    .filter((entry) => entry.score > 0);
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      Number(a.candidate.match.kind === "connector") -
        Number(b.candidate.match.kind === "connector") ||
      a.candidate.match.name.localeCompare(b.candidate.match.name)
  );
  const bounded = Math.max(1, Math.min(SEARCH_MCP_TOOLS_MAX_LIMIT, Math.floor(limit)));
  return withSchemaForBestMatch(scored.slice(0, bounded).map((entry) => entry.candidate));
}

/**
 * Only the best callable match carries its inputSchema: one schema is the
 * size of the whole rest of a result, and the model calls one tool. Every
 * other tool match names and describes itself; a search for its exact name
 * ranks it first and returns its schema. A tool on the wire or unreachable
 * needs no schema here at all.
 */
function withSchemaForBestMatch(candidates: readonly Candidate[]): McpCapabilityMatch[] {
  const best = candidates.find((candidate) => candidate.callable);
  return candidates.map(({ match, callable }) => {
    if (match.kind !== "tool" || (callable && match === best?.match)) return match;
    const { inputSchema: _schema, schemaDigest: _digest, ...card } = match;
    return {
      ...card,
      description: capText(card.description),
      hint: callable
        ? `Call search_mcp_tools with query "${match.name}" for its inputSchema, then call it.`
        : card.hint
    };
  });
}
