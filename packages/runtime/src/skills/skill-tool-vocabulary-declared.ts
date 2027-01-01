/**
 * What a skill declares (tool names, MCP servers) resolved onto Mokun's own
 * names, and whether a declaration covers a call.
 */

import { resolveEffectiveArtifactToolName } from "../tools/artifact/artifact-actions.js";
import { parseMcpServerId } from "../tools/mcp-tool-names.js";
import { DECLARED_TOOL_CAPABILITY, toolCallHasCapability } from "./skill-tool-capabilities.js";
import { isPlaywrightMcpToolName, rewriteForeignMcpToolNames } from "./skill-tool-vocabulary.js";
import { CLAUDE_TOOL_VOCABULARY, codeFrontdoorForLegacyTool } from "./skill-tool-vocabulary-map.js";

const CLAUDE_TO_MOKUN = new Map(CLAUDE_TOOL_VOCABULARY);
const CLAUDE_TO_MOKUN_LOWER = new Map(
  CLAUDE_TOOL_VOCABULARY.map(([claude, mokun]) => [claude.toLowerCase(), mokun] as const)
);
/** Map a foreign host tool name onto the Mokun name, or null if it is already Mokun / unknown. */
export function mapForeignToolName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  return CLAUDE_TO_MOKUN.get(trimmed) ?? CLAUDE_TO_MOKUN_LOWER.get(trimmed.toLowerCase()) ?? null;
}

/**
 * Claude tool names that show up in skill DECLARATIONS (`allowed-tools`,
 * `disallowed-tools`) but are not taught to the model or rewritten on live
 * calls: resolving them lets a declaration mean the Mokun tool doing that job.
 * `NotebookEdit` / `ExitPlanMode` have no Mokun equivalent and pass through.
 */
const DECLARED_ONLY_TOOL_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["BashOutput", "shell_read"],
  ["TaskOutput", "shell_read"],
  ["KillShell", "shell_kill"],
  ["KillBash", "shell_kill"],
  ["TaskStop", "shell_kill"],
  ["Agent", "spawn_subagent"],
  ["SendMessage", "subagent_task"],
  ["Skill", "load_skill"],
  ["SlashCommand", "load_skill"],
  ["NotebookRead", "workspace_read"]
];
const DECLARED_ONLY_TOOL_ALIASES = new Map<string, string>(
  DECLARED_ONLY_TOOL_PAIRS.map(([claude, mokun]) => [claude.toLowerCase(), mokun] as const)
);

/** Every foreign tool name Mokun resolves (taught vocabulary + declaration-only aliases). */
export const KNOWN_FOREIGN_TOOL_NAMES: readonly string[] = [
  ...new Set([...CLAUDE_TOOL_VOCABULARY, ...DECLARED_ONLY_TOOL_PAIRS].map(([claude]) => claude))
];

/**
 * Normalize one declared tool name to its Mokun spelling.
 *
 * `allowed-tools` entries carry Claude names, sometimes with an argument
 * matcher (`Bash(git:*)`), Copilot `mcp__server__tool`, or raw Playwright MCP
 * names. Unknown names pass through unchanged. Also used on the CALLED name
 * when matching policy, so both sides share one canonical spelling.
 */
export function normalizeDeclaredToolName(raw: string): string {
  const base = raw
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .replace(/\(.*\)$/, "")
    .trim();
  if (!base) return base;
  const rewritten = rewriteForeignMcpToolNames(base);
  if (rewritten !== base) return rewritten;
  if (isPlaywrightMcpToolName(base)) return "workspace_browser_verify";
  return mapForeignToolName(base) ?? DECLARED_ONLY_TOOL_ALIASES.get(base.toLowerCase()) ?? base;
}

/** `mcp__server`, `mcp__server__*`, `mcp_server_*` → `mcp_server_` (whole-server rule). */
function declaredMcpServerPrefix(declared: string): string | null {
  const m =
    /^mcp__([a-zA-Z0-9-]+(?:_[a-zA-Z0-9-]+)*)(?:__\*)?$/.exec(declared) ??
    /^mcp_([a-zA-Z0-9-]+(?:_[a-zA-Z0-9-]+)*)_\*$/.exec(declared);
  return m ? `mcp_${m[1]}_` : null;
}

/**
 * Whether a skill's declared tool reference covers a called tool.
 *
 * Same tool on both sides after normalization, legacy ↔ code frontdoor in
 * either direction (a declared frontdoor also covers the legacy tools behind
 * it: `workplan` blocks `project_map`), and for `Bash` / `Write` /
 * `Edit` the whole fail-closed capability derived from the tool-effects
 * registry (`skill-tool-capabilities.ts`), judged on this call's `args` when
 * given. Argument patterns (`Bash(rm:*)`) are stripped, so they block the
 * whole capability — Mokun cannot enforce Claude's argument matchers.
 * Whole-server MCP rules (`mcp__github`) cover every tool of that server.
 */
export function skillDeclaredToolMatches(
  declared: string,
  calledToolName: string,
  args?: Record<string, unknown> | string
): boolean {
  const d = normalizeDeclaredToolName(declared);
  const c = normalizeDeclaredToolName(calledToolName);
  if (!d || !c) return false;
  if (d === c || codeFrontdoorForLegacyTool(d) === c || codeFrontdoorForLegacyTool(c) === d) {
    return true;
  }
  if (
    normalizeDeclaredToolName(resolveEffectiveArtifactToolName(calledToolName, args ?? {})) === d
  ) {
    return true;
  }
  const capability = DECLARED_TOOL_CAPABILITY.get(d);
  if (capability && toolCallHasCapability(c, capability, args)) return true;
  const serverPrefix = declaredMcpServerPrefix(d);
  return serverPrefix !== null && c.startsWith(serverPrefix);
}

/** Collect MCP server ids a skill declared (`mcp_servers:` / `mcp:…` / mcp tool names). */
export function collectDeclaredMcpServerIds(deps?: {
  mcpServers?: readonly string[];
  tools?: ReadonlyArray<{ type: string; value: string }>;
}): string[] {
  if (!deps) return [];
  const out = new Set<string>();
  for (const server of deps.mcpServers ?? []) {
    if (server.trim()) out.add(server.trim());
  }
  for (const dep of deps.tools ?? []) {
    if ((dep.type === "mcp" || dep.type === "connector") && dep.value.trim()) {
      out.add(dep.value.trim());
      continue;
    }
    if (dep.type !== "tool") continue;
    const server = extractDeclaredMcpServerId(dep.value);
    if (server) out.add(server);
  }
  return [...out];
}

/** `Tool(args)` without its `(args)`: from the first `(` on the last line when the text ends in `)`. */
function withoutTrailingCall(text: string): string {
  if (!text.endsWith(")")) return text;
  const lineStart = Math.max(
    text.lastIndexOf("\n"),
    text.lastIndexOf("\r"),
    text.lastIndexOf("\u2028"),
    text.lastIndexOf("\u2029")
  );
  const at = text.indexOf("(", lineStart + 1);
  return at < 0 ? text : text.slice(0, at);
}

/** Server id from a declared MCP tool or `mcp_servers:` value; null if not MCP. */
export function extractDeclaredMcpServerId(raw: string): string | null {
  const base = withoutTrailingCall(raw.trim()).trim();
  if (!base) return null;
  const rewritten = rewriteForeignMcpToolNames(base);
  if (rewritten.startsWith("mcp_") && !rewritten.startsWith("mcp__")) {
    return parseMcpServerId(rewritten);
  }
  if (base.startsWith("mcp__")) {
    const rest = base.slice("mcp__".length);
    const plugin = rest.match(/^plugin_[a-zA-Z0-9-]+_([a-zA-Z0-9-]+)/);
    if (plugin?.[1]) return plugin[1];
    const server = rest.split("__")[0]?.trim();
    return server || null;
  }
  return null;
}

function slugMcpServerId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^mcp__/, "")
    .replace(/^mcp_/, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-mcp-server$/, "")
    .replace(/-mcp$/, "")
    .replace(/-server$/, "");
}

function declaredMcpServerKey(raw: string): string {
  const extracted = extractDeclaredMcpServerId(raw);
  return slugMcpServerId(extracted ?? raw);
}

/**
 * Map skill-declared MCP server names onto the live activation pool.
 *
 * Skills say `linear`, `mcp__penpot`, `Playwright`, `Microsoft Learn MCP Server`;
 * Mokun's pool uses the connected client id. Unmatched names stay unmatched —
 * the honesty card tells the model the server is not connected.
 */
export function matchDeclaredMcpServersToPool(
  declared: readonly string[],
  pool: Iterable<string>
): string[] {
  const byKey = new Map<string, string>();
  for (const id of pool) {
    const trimmed = id.trim();
    if (!trimmed) continue;
    const key = slugMcpServerId(trimmed);
    if (key && !byKey.has(key)) byKey.set(key, trimmed);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of declared) {
    if (!raw.trim()) continue;
    const hit = byKey.get(declaredMcpServerKey(raw));
    if (!hit || seen.has(hit)) continue;
    seen.add(hit);
    out.push(hit);
  }
  return out;
}
