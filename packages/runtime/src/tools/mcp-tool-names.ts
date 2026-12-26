/**
 * Bridged `mcp_<server>_<tool>` function names: how one is built, and which
 * connected server owns it.
 */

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
export function ownerAmong(toolName: string, extraServerIds: Iterable<string>): string | null {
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
