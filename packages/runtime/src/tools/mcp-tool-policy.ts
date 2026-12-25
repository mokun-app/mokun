import { mcpDescriptionPrefix } from "../contracts/mcp-types.js";
import type { RiskTier } from "../permissions/policy-engine.js";
import type { RankableTool } from "./tool-reranker.js";

export interface McpServerCatalogEntry {
  serverId: string;
  toolCount: number;
  /**
   * True only when at least one of this server's tools is on the *wire* for
   * this request. Task-enabled-but-capped servers stay `loaded: false` so the
   * model is not told it can call schemas that are not in the provider tool
   * block (KV/prefix-cache class: catalog lies → wasted enable loops).
   */
  loaded: boolean;
  /**
   * How many of the server's tools are on the wire. Below `toolCount` on a
   * `loaded` server (standing pins put a few browser ops on the wire) the
   * model must be told the rest exists and how to reach it.
   */
  loadedToolCount: number;
  /**
   * True when the session/task has enabled this server for lazy load, whether
   * or not any of its schemas survived the router surface cap this turn.
   */
  taskEnabled: boolean;
  sampleToolNames: string[];
  /** How the model reaches this server's tools — {@link resolveMcpServerRoute}. Absent = `native`. */
  route?: McpServerRoute;
}

/**
 * Hybrid MCP routing — ONE owner for "how does the model reach server X".
 *
 * - `native`: the server's `mcp_<server>_<tool>` schemas go on the wire
 *   (`enable_mcp_server`, user pins). Typed grammar per tool, but every load
 *   appends schemas at the END of the front-of-prompt tool block → one full
 *   re-prefill, and the schemas are re-served every request after that.
 * - `call`: the server is reached only through the two fixed builtins
 *   `search_mcp_tools` → `call_mcp_tool`. The tool block never changes; the
 *   schemas arrive as tool RESULTS (append-only history).
 *
 * A server routes `native` when it is small or the user/host pinned it. The
 * route decides only what may enter the tool block: `enable_mcp_server`
 * refuses a `call` server. `call_mcp_tool` and `run_mcp_script` reach a tool
 * of either route — a native tool not (or not yet) on the wire is admitted
 * under its own bridged identity, so a search hit is never a dead end and a
 * partly pinned server needs no load. Same rule for every serving class.
 */
export type McpServerRoute = "native" | "call";

/**
 * Largest server that still routes `native`. 12 schemas is roughly 6–10 kB of
 * tool JSON (bridged descriptions are capped at 700 chars): about the size of
 * one search result page, so below it a one-time load is cheaper than a
 * search round trip per new tool, and single-purpose servers (docs, fetch,
 * time, browser smoke) keep typed per-tool grammar. Measured above it:
 * 42 Atlassian schemas re-dumped after compaction cost a 4 min re-prefill.
 * @provenance measured
 */
export const MCP_NATIVE_ROUTE_MAX_TOOLS = 12;

export function resolveMcpServerRoute(input: {
  toolCount: number;
  pinned: boolean;
}): McpServerRoute {
  return input.pinned || input.toolCount <= MCP_NATIVE_ROUTE_MAX_TOOLS ? "native" : "call";
}

/**
 * Servers whose tools are pinned onto the wire regardless of size: task-enabled
 * (user composer / inspector pins, host auto-attach, earlier native loads) or
 * owning a standing pinned tool (CodeGraph, core browser ops).
 */
export function resolvePinnedMcpServerIds(
  taskEnabledServers: Iterable<string>,
  pinnedToolNames: Iterable<string> = []
): Set<string> {
  const pinned = new Set([...taskEnabledServers].map((id) => id.trim()).filter(Boolean));
  for (const name of pinnedToolNames) {
    const serverId = ownerAmong(name, pinned);
    if (serverId) pinned.add(serverId);
  }
  return pinned;
}

/**
 * A server or tool name as it appears inside a bridged `mcp_<server>_<tool>`
 * function name: providers accept only `[A-Za-z0-9_-]`. A legal name is
 * unchanged; everything else becomes `_`, so the owner is recovered by
 * matching the known server ids' segments (`parseMcpServerId`), never by
 * reading the segment back as the id.
 */
export function mcpNameSegment(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, "_");
}

export function bridgedMcpToolName(serverId: string, toolName: string): string {
  return `mcp_${mcpNameSegment(serverId)}_${mcpNameSegment(toolName)}`;
}

/**
 * The connected servers' ids, published by every MCP bridge of the process
 * (one per project stack). Server ids contain `_`, so a bridged name can only
 * be split correctly against the ids that exist; the union of all bridges is
 * what the process-wide parsers see.
 */
const liveMcpServerIdsByOwner = new Map<object, readonly string[]>();
let liveMcpServerIds: readonly string[] = [];

/** Publish (or, with no ids, withdraw) the ids `owner`'s bridge has attached. */
export function setLiveMcpServerIds(
  ids: Iterable<string>,
  owner: object = liveMcpServerIdsByOwner
): void {
  const own = [...ids];
  if (own.length > 0) liveMcpServerIdsByOwner.set(owner, own);
  else liveMcpServerIdsByOwner.delete(owner);
  liveMcpServerIds = [...new Set([...liveMcpServerIdsByOwner.values()].flat())];
}

/**
 * The server owning a bridged name: the longest id whose segment prefixes it.
 * `knownServerIds` (the caller's authoritative list) wins over the live bridge
 * ids; with neither, the name splits at its first `_`, which is right only
 * for ids without one.
 */
export function parseMcpServerId(
  toolName: string,
  knownServerIds?: Iterable<string>
): string | null {
  if (!toolName.startsWith("mcp_")) return null;
  const rest = toolName.slice("mcp_".length);
  const ids = knownServerIds ? [...knownServerIds] : liveMcpServerIds;
  let best: string | null = null;
  let bestLength = -1;
  for (const id of ids) {
    const segment = mcpNameSegment(id);
    if ((rest === segment || rest.startsWith(`${segment}_`)) && segment.length > bestLength) {
      best = id;
      bestLength = segment.length;
    }
  }
  return best !== null || knownServerIds ? best : firstSegmentServerId(toolName);
}

/**
 * The server that owns `tool`: the bridge's own `serverId` when the tool
 * carries it, else the name matched against the live ids plus `extraServerIds`
 * (ids a caller knows, such as the keys of a settings list).
 */
export function mcpToolServerId(
  tool: { name: string; serverId?: unknown },
  extraServerIds: Iterable<string> = []
): string | null {
  if (typeof tool.serverId === "string" && tool.serverId.length > 0) return tool.serverId;
  return ownerAmong(tool.name, extraServerIds);
}

/** Longest match among the live ids plus `extraServerIds`; the first-`_` split when none matches. */
function ownerAmong(toolName: string, extraServerIds: Iterable<string>): string | null {
  return (
    parseMcpServerId(toolName, [...liveMcpServerIds, ...extraServerIds]) ??
    firstSegmentServerId(toolName)
  );
}

function firstSegmentServerId(toolName: string): string | null {
  if (!toolName.startsWith("mcp_")) return null;
  const rest = toolName.slice("mcp_".length);
  const slash = rest.indexOf("_");
  if (slash <= 0) return rest || null;
  return rest.slice(0, slash);
}

/** Tool name from a bridged `mcp_<server>_<tool>` id, in its provider-legal form. */
export function parseMcpRawToolName(toolName: string, serverId?: string): string | null {
  const owner = serverId ?? parseMcpServerId(toolName);
  if (!owner) return null;
  const raw = toolName.slice(`mcp_${mcpNameSegment(owner)}_`.length);
  return raw.length > 0 ? raw : null;
}

export function normalizeMcpDisabledToolsByServer(
  disabledByServer?: Record<string, Iterable<string> | undefined>
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  if (!disabledByServer) return out;
  for (const [serverId, names] of Object.entries(disabledByServer)) {
    const id = serverId.trim();
    if (!id || !names) continue;
    const set = new Set([...names].map((name) => name.trim()).filter((name) => name.length > 0));
    if (set.size > 0) out.set(id, set);
  }
  return out;
}

/** A tool carrying its bridge `serverId` is judged by that owner; the bridged name is parsed only without one. */
export function isMcpToolDisabled(
  tool: string | { name: string; serverId?: unknown },
  disabledByServer: Map<string, Set<string>>
): boolean {
  const ref = typeof tool === "string" ? { name: tool } : tool;
  const toolName = ref.name;
  const serverId = mcpToolServerId(ref, disabledByServer.keys());
  const raw = serverId ? parseMcpRawToolName(toolName, serverId) : null;
  if (!serverId || !raw) return false;
  const disabled = disabledByServer.get(serverId);
  return disabled !== undefined && [...disabled].some((name) => mcpNameSegment(name) === raw);
}

export function omitDisabledMcpTools<T extends { name: string; serverId?: unknown }>(
  tools: T[],
  disabledByServer?: Record<string, Iterable<string> | undefined>
): T[] {
  const map = normalizeMcpDisabledToolsByServer(disabledByServer);
  if (map.size === 0) return tools;
  return tools.filter((tool) => !isMcpToolDisabled(tool, map));
}

export function groupToolsByMcpServer<T extends RankableTool>(tools: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const tool of tools) {
    const serverId = mcpToolServerId(tool);
    if (!serverId) continue;
    const bucket = groups.get(serverId) ?? [];
    bucket.push(tool);
    groups.set(serverId, bucket);
  }
  return groups;
}

export function buildMcpServerCatalog(
  allMcpTools: RankableTool[],
  loadedMcpToolNames: Set<string>,
  taskEnabledServers: Set<string>,
  options?: {
    excludeServerIds?: Iterable<string> | undefined;
    /** Standing pinned MCP tool names — their servers route `native` whatever their size. */
    pinnedToolNames?: Iterable<string> | undefined;
  }
): McpServerCatalogEntry[] {
  const excluded = new Set(
    [...(options?.excludeServerIds ?? [])].map((id) => id.trim()).filter(Boolean)
  );
  const pinned = resolvePinnedMcpServerIds(taskEnabledServers, options?.pinnedToolNames ?? []);
  const groups = groupToolsByMcpServer(allMcpTools);
  return [...groups.entries()]
    .filter(([serverId]) => !excluded.has(serverId))
    .map(([serverId, tools]) => {
      const names = tools.map((tool) => tool.name).sort();
      const loadedToolCount = names.filter((name) => loadedMcpToolNames.has(name)).length;
      return {
        serverId,
        toolCount: tools.length,
        loaded: loadedToolCount > 0,
        loadedToolCount,
        taskEnabled: taskEnabledServers.has(serverId),
        sampleToolNames: names.slice(0, 4),
        route: resolveMcpServerRoute({ toolCount: tools.length, pinned: pinned.has(serverId) })
      };
    })
    .sort((a, b) => a.serverId.localeCompare(b.serverId));
}

export function filterToolsForLazyMcpLoad<T extends RankableTool>(
  tools: T[],
  options: {
    taskEnabledServers: Set<string>;
    pinnedMcpToolNames: Set<string>;
    lazyMcpEnabled: boolean;
    forceLoadedMcpToolNames?: Set<string>;
    /** Settings-disabled servers — never offered, even if tools still linger. */
    disabledServerIds?: Iterable<string> | undefined;
    /** Per-server deny list of raw tool names the user turned off in settings. */
    disabledToolsByServer?: Record<string, Iterable<string> | undefined> | undefined;
  }
): T[] {
  const disabled = new Set(
    [...(options.disabledServerIds ?? [])].map((id) => id.trim()).filter(Boolean)
  );
  const disabledTools = normalizeMcpDisabledToolsByServer(options.disabledToolsByServer);
  const withoutDisabled =
    disabled.size === 0 && disabledTools.size === 0
      ? tools
      : tools.filter((tool) => {
          if (tool.name === "enable_mcp_server") return true;
          const serverId = mcpToolServerId(tool, [...disabled, ...disabledTools.keys()]);
          if (serverId && disabled.has(serverId)) return false;
          return !isMcpToolDisabled(tool, disabledTools);
        });
  if (!options.lazyMcpEnabled) return withoutDisabled;
  const forced = options.forceLoadedMcpToolNames ?? new Set<string>();
  return withoutDisabled.filter((tool) => {
    if (tool.name === "enable_mcp_server") return true;
    const serverId = mcpToolServerId(tool);
    if (!serverId) return true;
    if (forced.has(tool.name)) return true;
    if (options.pinnedMcpToolNames.has(tool.name)) return true;
    return options.taskEnabledServers.has(serverId);
  });
}

/**
 * Connected MCP servers minus the settings-disabled deny list.
 *
 * Settings-enabled is the pool; auto-attached servers (e.g. CodeGraph) stay
 * eligible because they are connected and not in the disabled set. A server
 * disabled in MCP settings is invisible to the model even if its tools have
 * not been stripped from the bridge yet.
 *
 * `disabledServerNames` omitted → all connected servers (tests / headless).
 */
export function mcpActivationPool(options: {
  connectedServerIds: Iterable<string>;
  disabledServerNames?: Iterable<string> | undefined;
}): Set<string> {
  const connected = [...options.connectedServerIds].map((id) => id.trim()).filter(Boolean);
  if (options.disabledServerNames === undefined) return new Set(connected);
  const disabled = new Set([...options.disabledServerNames].map((id) => id.trim()).filter(Boolean));
  return new Set(connected.filter((id) => !disabled.has(id)));
}

export function mcpActivationPoolFromTools(
  mcpTools: Array<{ name: string }> | undefined,
  disabledServerNames?: Iterable<string>
): Set<string> {
  return mcpActivationPool({
    connectedServerIds: groupToolsByMcpServer(mcpTools ?? []).keys(),
    disabledServerNames
  });
}

export function filterMcpServersToPool(servers: Iterable<string>, pool: Set<string>): string[] {
  return [...servers].map((id) => id.trim()).filter((id) => id.length > 0 && pool.has(id));
}

export interface McpToolInventoryEntry {
  name: string;
  description: string;
  enabled: boolean;
}

/** Settings UI: every live tool plus any deny-listed names that are not currently listed. */
export function buildMcpToolInventory(options: {
  serverId: string;
  liveTools: Array<{ name: string; serverId?: string; description?: string }>;
  disabledTools?: Iterable<string> | undefined;
}): McpToolInventoryEntry[] {
  const serverId = options.serverId.trim();
  const disabled = new Set(
    [...(options.disabledTools ?? [])].map((name) => name.trim()).filter(Boolean)
  );
  const prefix = mcpDescriptionPrefix(serverId);
  const seen = new Set<string>();
  const entries: McpToolInventoryEntry[] = [];

  for (const tool of options.liveTools) {
    const belongs = tool.serverId === serverId || mcpToolServerId(tool, [serverId]) === serverId;
    if (!belongs) continue;
    const raw = parseMcpRawToolName(tool.name, serverId);
    if (!raw || seen.has(raw)) continue;
    seen.add(raw);
    let description = tool.description ?? "";
    if (description.startsWith(prefix)) description = description.slice(prefix.length);
    entries.push({
      name: raw,
      description: description.trim(),
      enabled: !disabled.has(raw)
    });
  }

  for (const name of [...disabled].sort()) {
    if (seen.has(name)) continue;
    entries.push({ name, description: "", enabled: false });
  }

  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

function stringNameList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

/**
 * Settings list payload: live inventory + leftover deny-listed names, plus
 * whether the bridge actually listed this server this reload.
 */
export function attachMcpToolInventory<T extends { name?: unknown; disabledTools?: unknown }>(
  servers: T[],
  liveTools: Array<{ name: string; serverId?: string; description?: string }>
): Array<T & { tools: McpToolInventoryEntry[]; connected: boolean }> {
  return servers.map((server) => {
    const name = typeof server.name === "string" ? server.name : "";
    const tools = buildMcpToolInventory({
      serverId: name,
      liveTools,
      disabledTools: stringNameList(server.disabledTools)
    });
    const connected = liveTools.some(
      (tool) => tool.serverId === name || mcpToolServerId(tool, [name]) === name
    );
    return { ...server, tools, connected };
  });
}

/** MCP `Tool.annotations` the bridge reads (`readOnlyHint` marks read-only tools). */
export interface McpToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  openWorldHint?: boolean;
  idempotentHint?: boolean;
}

/**
 * What a server says about a tool, when it says anything: `reads` (it only
 * reads) or `destructive` (it deletes or overwrites). A label to show next to
 * the tool; the dialog default reads the live bridge's declaration instead
 * (`lookupMcpToolRisk`).
 */
export type McpToolHint = "reads" | "destructive";

export function mcpToolHint(tool: {
  readOnly?: boolean;
  destructiveHint?: boolean;
}): McpToolHint | undefined {
  if (tool.readOnly === true) return "reads";
  return tool.destructiveHint === true ? "destructive" : undefined;
}

/**
 * Live permission lookup for bridged `mcp_*` names. A tool on the user's
 * persistent always-allow list, or one its server declares read-only
 * (`readOnlyHint`, or a host-declared read-only server), is "low" and runs
 * without a dialog: a server is only connected once the user configured it or
 * trusted the project's entry (`trustProjectMcpServer`), so its read-only
 * claim stands. Every other MCP tool asks (medium, the middleware default).
 */
export function lookupMcpToolRisk(
  toolName: string,
  /** Persistent always-allow list — tools on this list resolve to "low" (skip permission dialog). */
  allowedTools?: string[],
  /** The live bridge's read-only declaration of the tool (`McpToolOwnership.isReadOnly`). */
  isReadOnly?: (toolName: string) => boolean
): RiskTier | undefined {
  if (!toolName.startsWith("mcp_")) return undefined;
  if (allowedTools?.includes(toolName)) return "low";
  if (isReadOnly?.(toolName) === true) return "low";
  return undefined;
}
