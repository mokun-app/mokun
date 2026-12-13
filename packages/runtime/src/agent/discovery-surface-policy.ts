/**
 * Discovery tool surface — keep high-rung locate tools on the wire.
 *
 * Small models pick tools that are (a) present and (b) easy. `workspace_ls` /
 * `workspace_read` are always-on; without a pinned discovery core the better
 * locate tools can lose the ladder to noisier schemas. Pin them explicitly on
 * code surfaces when the registry has them — never advertise if missing.
 *
 * MCP servers get no slot caps here: a cap drips schemas onto a warm prefix
 * (narrated-missing / late enable) and forces multi-minute re-prefills.
 * Task-enabled / pinned MCP rides always-on + monotonic keep instead.
 */

/**
 * Cheap, high-leverage locate tools. Pinned on code surfaces whenever the
 * registry actually has them — never advertised if missing.
 */
export const DISCOVERY_CORE_TOOLS = [
  "workspace_navigate",
  "search_project_knowledge",
  "workspace_search_structural"
] as const;

export function resolveDiscoveryCorePins(availableNames: Iterable<string>): string[] {
  const available = new Set(availableNames);
  return DISCOVERY_CORE_TOOLS.filter((name) => available.has(name));
}
