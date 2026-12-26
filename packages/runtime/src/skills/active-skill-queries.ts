/**
 * Projections over a conversation's active skills (`SkillService.activeMeta`):
 * path lookups, output-policy inputs, declared MCP servers, disallowed tools.
 */

import type { DiscoveredSkillMeta } from "./lazy-loader.js";
import type { SkillOutputPolicyInput } from "./skill-output-policy.js";
import type { SkillPathLookup } from "../utils/skill-grant-roots.js";
import {
  collectDeclaredMcpServerIds,
  normalizeDeclaredToolName
} from "./skill-tool-vocabulary-declared.js";

/** Active skills' ids and on-disk roots — for skill-relative file reads. */
export function activeSkillPaths(active: readonly DiscoveredSkillMeta[]): SkillPathLookup[] {
  return active.map((m) => ({
    id: m.id,
    name: m.name,
    ...(m.legacyIds ? { legacyIds: m.legacyIds } : {}),
    sourceDir: m.sourceDir,
    source: m.source,
    ...(m.pluginRoot ? { pluginRoot: m.pluginRoot } : {})
  }));
}

/** Policy inputs for active skills (output ownership, directives). */
export function activeSkillPolicyInputs(
  active: readonly DiscoveredSkillMeta[]
): SkillOutputPolicyInput[] {
  return active.map((m) => ({
    ownsOutput: m.ownsOutput,
    intermediateFiles: m.intermediateFiles,
    deniedOutputs: m.deniedOutputs
  }));
}

/**
 * MCP servers the active skills declared they need (`mcp_servers:` / `mcp:…`).
 * Raw names (Copilot `mcp__penpot`, "Microsoft Learn MCP Server") stay as
 * declared — the chat-plan matches them onto the live activation pool.
 */
export function activeSkillDeclaredMcpServers(active: readonly DiscoveredSkillMeta[]): string[] {
  const out = new Set<string>();
  for (const meta of active) {
    for (const id of collectDeclaredMcpServerIds(meta.dependencies)) out.add(id);
  }
  return [...out];
}

/**
 * Tools the active skills declared must NOT be available (`disallowed-tools`).
 * Authors use it for autonomous loops that must never stop to ask a question.
 */
export function activeSkillDisallowedTools(active: readonly DiscoveredSkillMeta[]): string[] {
  const out = new Set<string>();
  for (const meta of active) {
    for (const raw of meta.disallowedTools ?? []) out.add(normalizeDeclaredToolName(raw));
  }
  return [...out];
}
