/**
 * Foreign-harness → Mokun vocabulary for imported skills.
 *
 * Skills authored for Claude Code, Copilot, or Smithery instruct the model in
 * another host's tool names, MCP spellings, and "preinstalled" runtimes.
 * Mokun has an equivalent for every one of those jobs — without a translation
 * the model reads instructions for tools and binaries that do not exist here.
 *
 * This is a vocabulary card + a narrow rewrite, not an alias layer: the tool
 * block stays exactly as it is (it is the KV-cache prefix). The card rides
 * inside the skill injection, so it appears only while an affected skill is
 * loaded. Live tool *calls* (`Read`, `mcp__server__tool`) are rewritten onto
 * the Mokun name + argument shape before snapshot / execute — still one schema
 * on the wire. `mcp__server__tool` is unambiguous, so those spellings are also
 * rewritten in the injected body; Playwright/Office/Smithery assumptions keep a
 * card because the Mokun equivalent does not take the same arguments.
 */

import { findLibreOffice } from "../tools/document/office-render.js";
import { resolveEffectiveArtifactToolName } from "../tools/artifact/artifact-actions.js";
import { parseMcpServerId } from "../tools/mcp-tool-policy.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import {
  EXTERNAL_READ_ARGUMENTS,
  PATH_NAMED_NON_PATH_ARGUMENTS,
  permissionPathArgumentKeys,
  TOOL_PERMISSION_PATH_ARGUMENTS
} from "../tools/tool-effects-path-arguments.js";
import { READ_TARGET_ARGUMENTS } from "../tools/tool-effects-read-targets.js";
import { DECLARED_TOOL_CAPABILITY, toolCallHasCapability } from "./skill-tool-capabilities.js";
import { TOOL_URL_ARGUMENTS } from "../tools/tool-arg-targets.js";
import { FILE_WRITE_TOOLS } from "../tools/tool-effects.js";
import type { SkillSurfaceMode } from "./skill-surface.js";

/** Claude / Codex / Copilot tool name → the Mokun tool that does the same job. */
export const CLAUDE_TOOL_VOCABULARY: ReadonlyArray<readonly [string, string]> = [
  ["Read", "workspace_read"],
  ["Write", "workspace_create"],
  ["Edit", "workspace_replace"],
  ["MultiEdit", "workspace_replace"],
  ["str_replace", "workspace_replace"],
  ["StrReplace", "workspace_replace"],
  ["search_replace", "workspace_replace"],
  ["Bash", "shell_exec"],
  ["Shell", "shell_exec"],
  ["Grep", "workspace_search"],
  ["Glob", "workspace_glob"],
  ["LS", "workspace_ls"],
  ["Delete", "workspace_delete"],
  ["WebSearch", "web_search"],
  ["WebFetch", "web_fetch"],
  ["AskUserQuestion", "request_user_input"],
  ["TodoWrite", "update_todo_list"],
  ["Task", "spawn_subagent"],
  ["ApplyPatch", "workspace_replace"],
  ["apply_patch", "workspace_replace"]
];

const SHELL_TOOLS = ["shell_exec", "shell_start"];
const READ_TOOLS = [
  "workspace_read",
  "workspace_read_skeleton",
  "workspace_read_symbol",
  "workspace_reduce",
  "workspace_ls",
  "workspace_glob",
  "workspace_search",
  "workspace_navigate"
];
const EDIT_TOOLS = [
  "notebook_edit",
  "workspace_create",
  "workspace_append",
  "workspace_replace",
  "workspace_edit_anchored",
  "workspace_replace_symbol",
  "workspace_rename_symbol",
  "workspace_delete",
  "workspace_move",
  "workspace_revert",
  "edit_document"
];

/** The tools that remove files: their own permission level (`Delete(path)`), never implied by an edit grant. */
export const DELETE_TOOLS: readonly string[] = ["workspace_delete"];

/** Claude names whose family includes deletion for deny / ask rules but not for an allow grant. */
export const EDIT_FAMILY_NAMES: ReadonlySet<string> = new Set([
  "Edit",
  "MultiEdit",
  "Write",
  "NotebookEdit"
]);

/**
 * Claude tool name → EVERY Mokun tool of that family. Rules and matchers that
 * name a Claude tool (`Bash(npm test:*)`, a hook matcher `Edit|Write`, an
 * agent's `tools:` list) mean the whole family, unlike the one-call
 * translation above.
 */
const CLAUDE_TOOL_FAMILIES: Readonly<Record<string, readonly string[]>> = {
  Bash: SHELL_TOOLS,
  Read: READ_TOOLS,
  Grep: ["workspace_search"],
  Glob: ["workspace_glob"],
  LS: ["workspace_ls"],
  Edit: EDIT_TOOLS,
  Delete: DELETE_TOOLS,
  MultiEdit: EDIT_TOOLS,
  Write: EDIT_TOOLS,
  NotebookEdit: EDIT_TOOLS,
  WebFetch: ["web_fetch"],
  WebSearch: ["web_search"]
};

/** Every Claude tool name that has a family above (the names a rule may spell). */
export const CLAUDE_FAMILY_NAMES: readonly string[] = Object.keys(CLAUDE_TOOL_FAMILIES);

/**
 * What a deny / ask rule naming a Claude tool restricts: the grant family plus
 * every tool the registries declare for the same job — each tool that writes
 * files for `Edit` / `Write` / `MultiEdit` / `NotebookEdit`, each tool that
 * fetches a declared URL for `WebFetch`, each non-writing tool with a declared
 * path argument for `Read`. A grant (allow) stays the hand-picked
 * family, so a new writer is restricted at once and never granted unasked.
 * A tool that writes only on some arguments (`web_fetch` collect) is not in the
 * static list: an `Edit` restriction takes it per call (`ParsedPermissionRule.editFamily`).
 */
export function claudeRestrictionFamily(name: string): readonly string[] | undefined {
  const grant = CLAUDE_TOOL_FAMILIES[name];
  if (EDIT_FAMILY_NAMES.has(name)) return [...new Set([...(grant ?? []), ...FILE_WRITE_TOOLS])];
  if (name === "WebFetch")
    return [...new Set([...(grant ?? []), ...Object.keys(TOOL_URL_ARGUMENTS)])];
  if (name === "Read") return [...new Set([...(grant ?? []), ...pathReadingTools()])];
  return grant;
}

let pathReadingToolNames: readonly string[] | undefined;

/**
 * Every builtin with a path argument the permission facts read: a `Read` rule
 * must judge it as it judges `workspace_read`. Shell tools belong to `Bash`
 * rules (their path is a working folder), and a file writer counts only when
 * it also declares a read-side path (an analysis' inputs, a template).
 */
function pathReadingTools(): readonly string[] {
  pathReadingToolNames ??= BUILTIN_TOOLS.flatMap((tool) => {
    const name = tool.function.name;
    if (SHELL_TOOLS.includes(name)) return [];
    const props = Object.keys(
      (tool.function.parameters as { properties?: Record<string, unknown> }).properties ?? {}
    );
    const notPaths = new Set(PATH_NAMED_NON_PATH_ARGUMENTS[name] ?? []);
    const pathProps = props.filter(
      (key) => permissionPathArgumentKeys(name, {}).has(key) && !notPaths.has(key)
    );
    const readSide = new Set([
      ...(TOOL_PERMISSION_PATH_ARGUMENTS[name] ?? []),
      ...(READ_TARGET_ARGUMENTS[name] ?? []),
      ...(EXTERNAL_READ_ARGUMENTS[name] ?? [])
    ]);
    const reads = FILE_WRITE_TOOLS.has(name)
      ? pathProps.some((k) => readSide.has(k))
      : pathProps.length > 0;
    return reads ? [name] : [];
  });
  return pathReadingToolNames;
}

/** Mokun tools a Claude tool name covers (`Bash` → the shell tools), else undefined. */
export function claudeToolFamily(name: string): readonly string[] | undefined {
  return CLAUDE_TOOL_FAMILIES[name];
}

/** A legacy call re-addressed to its frontdoor: the tool plus the selector args the old name implied. */
export interface LegacyFrontdoorCall {
  tool: string;
  impliedArgs: Readonly<Record<string, string>>;
}

/**
 * Legacy tool name → the canonical code-mode frontdoor call that replaces it
 * (AGENTS.md code surface). The one owner of that mapping: `aliasInboundToolArgs`
 * applies `impliedArgs` only to a call that arrived under the legacy name, so a
 * call to the frontdoor itself keeps the selector the model wrote. Chat keeps
 * the legacy names its groups offer.
 */
export function codeFrontdoorCallForLegacyTool(name: string): LegacyFrontdoorCall | null {
  if (name === "project_map") return { tool: "workplan", impliedArgs: { scope: "project_map" } };
  if (name === "workspace_glob") return { tool: "workspace_ls", impliedArgs: {} };
  if (name === "workspace_read_skeleton") {
    return { tool: "workspace_read", impliedArgs: { view: "skeleton" } };
  }
  const shell = /^shell_(read|wait|stdin|kill|list)$/u.exec(name);
  if (shell) return { tool: "shell_task", impliedArgs: { action: shell[1]! } };
  if (name.startsWith("git_")) return { tool: "git", impliedArgs: { action: name.slice(4) } };
  if (name === "web_collect") return { tool: "web_fetch", impliedArgs: { mode: "collect" } };
  // Browser verify runs the static smoke itself when no browser is available.
  if (name === "workspace_web_smoke") return { tool: "workspace_browser_verify", impliedArgs: {} };
  return null;
}

/** The frontdoor tool a legacy code tool name maps to, else null. */
export function codeFrontdoorForLegacyTool(name: string): string | null {
  return codeFrontdoorCallForLegacyTool(name)?.tool ?? null;
}

/** The Mokun tool a vocabulary target names on one surface. */
export function mokunToolForSurface(name: string, surface: SkillSurfaceMode): string {
  return surface === "code" ? (codeFrontdoorForLegacyTool(name) ?? name) : name;
}

/**
 * Names that are not ordinary English — a single hit is evidence. "Read" /
 * "Write" / "Edit" / "Task" still need two distinct matches.
 */
const UNIQUE_CLAUDE_TOOL_NAMES = new Set([
  "str_replace",
  "StrReplace",
  "search_replace",
  "MultiEdit",
  "WebSearch",
  "WebFetch",
  "ApplyPatch",
  "apply_patch"
]);

const CLAUDE_TOOL_NAME_RE = new RegExp(
  `\\b(${CLAUDE_TOOL_VOCABULARY.map(([claude]) => claude).join("|")})\\b`,
  "g"
);

const PLAYWRIGHT_MCP_TOOLS = [
  "browser_navigate",
  "browser_snapshot",
  "browser_click",
  "browser_type",
  "browser_fill",
  "browser_take_screenshot",
  "browser_hover",
  "browser_select_option",
  "browser_press_key",
  "browser_evaluate",
  "browser_wait_for"
] as const;

const PLAYWRIGHT_MCP_NAME_RE = new RegExp(`\\b(${PLAYWRIGHT_MCP_TOOLS.join("|")})\\b`, "g");
const PLAYWRIGHT_MCP_TOOL_SET = new Set<string>(PLAYWRIGHT_MCP_TOOLS);

export function isPlaywrightMcpToolName(name: string): boolean {
  return PLAYWRIGHT_MCP_TOOL_SET.has(name);
}

const OFFICE_RUNTIME_RE =
  /\b(openpyxl|pptxgenjs|markitdown|python-pptx|python-docx|soffice|libreoffice|pdftoppm)\b/i;

export type SkillHostDialectNeed = {
  claudeTools: boolean;
  mcpDialect: boolean;
  playwrightMcp: boolean;
  officeRuntime: boolean;
  smitheryCli: boolean;
};

const EMPTY_DIALECT: SkillHostDialectNeed = {
  claudeTools: false,
  mcpDialect: false,
  playwrightMcp: false,
  officeRuntime: false,
  smitheryCli: false
};

const CLAUDE_ONLY_DIALECT: SkillHostDialectNeed = { ...EMPTY_DIALECT, claudeTools: true };

/**
 * Whether a skill text is written in Claude's tool vocabulary.
 *
 * Case-sensitive. Two distinct names, or one unique non-English name
 * (`str_replace`). One capitalised "Read" mid-sentence is not evidence.
 */
export function skillTextNamesClaudeTools(text: string): boolean {
  if (!text) return false;
  const seen = new Set(text.match(CLAUDE_TOOL_NAME_RE) ?? []);
  if (seen.size >= 2) return true;
  for (const name of seen) {
    if (UNIQUE_CLAUDE_TOOL_NAMES.has(name)) return true;
  }
  return false;
}

/**
 * Rewrite Copilot / Claude-plugin MCP spellings onto Mokun `mcp_<server>_<tool>`.
 *
 * Plugin form first so `mcp__plugin_asana_asana__create_task` does not collapse
 * into a bogus `mcp_plugin_asana` server id.
 */
export function rewriteForeignMcpToolNames(text: string): string {
  if (!text || !text.includes("mcp__")) return text;
  return text
    .replace(/mcp__plugin_[a-zA-Z0-9-]+_([a-zA-Z0-9-]+)__([a-zA-Z0-9_-]+)/g, "mcp_$1_$2")
    .replace(/mcp__([a-zA-Z0-9-]+)__([a-zA-Z0-9_-]+)/g, "mcp_$1_$2");
}

export function skillTextNamesMcpDialect(text: string): boolean {
  return Boolean(text) && text.includes("mcp__");
}

export function skillTextNamesPlaywrightMcp(text: string): boolean {
  if (!text) return false;
  if (/playwright\s+mcp/i.test(text) || /from playwright(?:\.sync_api)? import/i.test(text)) {
    return true;
  }
  return new Set(text.match(PLAYWRIGHT_MCP_NAME_RE) ?? []).size >= 2;
}

export function skillTextAssumesForeignRuntime(text: string): boolean {
  return Boolean(text) && OFFICE_RUNTIME_RE.test(text);
}

export function skillLooksLikeSmitheryCli(skill: {
  id?: string;
  name?: string;
  content?: string;
}): boolean {
  const label = `${skill.id ?? ""} ${skill.name ?? ""}`.toLowerCase();
  if (/\bsmithery\b/.test(label) && /\bcli\b/.test(label)) return true;
  const text = skill.content ?? "";
  return /@smithery\/cli/.test(text) || /\bsmithery mcp\b/i.test(text);
}

export function detectSkillHostDialect(skill: {
  id?: string;
  name?: string;
  content: string;
}): SkillHostDialectNeed {
  const text = skill.content;
  return {
    claudeTools: skillTextNamesClaudeTools(text),
    mcpDialect: skillTextNamesMcpDialect(text),
    playwrightMcp: skillTextNamesPlaywrightMcp(text),
    officeRuntime: skillTextAssumesForeignRuntime(text),
    smitheryCli: skillLooksLikeSmitheryCli(skill)
  };
}

export function mergeSkillHostDialectNeeds(
  needs: readonly SkillHostDialectNeed[]
): SkillHostDialectNeed {
  return needs.reduce<SkillHostDialectNeed>(
    (acc, need) => ({
      claudeTools: acc.claudeTools || need.claudeTools,
      mcpDialect: acc.mcpDialect || need.mcpDialect,
      playwrightMcp: acc.playwrightMcp || need.playwrightMcp,
      officeRuntime: acc.officeRuntime || need.officeRuntime,
      smitheryCli: acc.smitheryCli || need.smitheryCli
    }),
    { ...EMPTY_DIALECT }
  );
}

export function skillNeedsHostDialectCard(need: SkillHostDialectNeed): boolean {
  return (
    need.claudeTools ||
    need.mcpDialect ||
    need.playwrightMcp ||
    need.officeRuntime ||
    need.smitheryCli
  );
}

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
  if (PLAYWRIGHT_MCP_TOOL_SET.has(base)) return "workspace_browser_verify";
  return mapForeignToolName(base) ?? DECLARED_ONLY_TOOL_ALIASES.get(base.toLowerCase()) ?? base;
}

/** `mcp__server`, `mcp__server__*`, `mcp_server_*` → `mcp_server_` (whole-server rule). */
function declaredMcpServerPrefix(declared: string): string | null {
  const m =
    /^mcp__([a-zA-Z0-9-]+)(?:__\*)?$/.exec(declared) ?? /^mcp_([a-zA-Z0-9-]+)_\*$/.exec(declared);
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

/**
 * Compact mapping card. Deterministic (fixed order, no skill-specific text) so
 * the injected block stays byte-stable across turns for KV-cache reuse.
 * Sections are omitted unless that dialect was detected on an injected skill.
 * Rendered per surface: code names only code-surface tools (canonical
 * frontdoors, no chat group loader, no chat Office renderers).
 */
export function buildSkillToolVocabularyCard(
  need: SkillHostDialectNeed = CLAUDE_ONLY_DIALECT,
  surface: SkillSurfaceMode = "code"
): string {
  const sections: string[] = [];
  if (need.claudeTools) {
    const pairs = CLAUDE_TOOL_VOCABULARY.map(
      ([claude, mokun]) => `\`${claude}\`→\`${mokunToolForSurface(mokun, surface)}\``
    ).join(" · ");
    sections.push("**Tool names below are Claude Code names — call the Mokun equivalent:**", pairs);
  }
  if (need.mcpDialect) {
    sections.push(
      "**MCP names below use another host's spelling — call Mokun `mcp_<server>_<tool>`:**",
      "`mcp__server__tool`→`mcp_server_tool` · `mcp__plugin_<plugin>_<server>__<tool>`→`mcp_<server>_<tool>`.",
      "A raw MCP name (`take_snapshot`) is `mcp_<server>_take_snapshot` once that server is loaded (`enable_mcp_server`)."
    );
  }
  if (need.playwrightMcp) {
    sections.push(
      "**Browser automation:** use Mokun `workspace_browser_verify`, not Playwright MCP names (`browser_navigate`, `browser_snapshot`, …) and not `from playwright.sync_api` in the shell. Playwright Python is not bundled."
    );
  }
  if (need.officeRuntime) {
    sections.push(
      "**Skill scripts assume a preinstalled Office/Python runtime that `shell_exec` does not have.**",
      surface === "chat"
        ? "Create Office files with `create_document` / `create_presentation` / spreadsheet tools, or tabular work with `run_analysis` (pandas + openpyxl only)."
        : "Do tabular / .xlsx work with `run_analysis` (pandas + openpyxl only); Word/PowerPoint renderers are not offered on this surface.",
      // Capability discovery, not a static claim: an installed LibreOffice is named as such.
      findLibreOffice()
        ? "`markitdown`, `pdftoppm`, and extra pip/npm packages are not available. LibreOffice is installed here, but Office files are created, converted and rendered by Mokun's own tools — do not shell `soffice`. If a binary or import is missing, say so — do not `pip install` / `npm install` / invent a converter."
        : "LibreOffice (`soffice`), `markitdown`, `pdftoppm`, and extra pip/npm packages are not available. If a binary or import is missing, say so — do not `pip install` / `npm install` / invent a converter."
    );
  }
  if (need.smitheryCli) {
    sections.push(
      "**Smithery CLI is a parallel MCP installer — do not run it.**",
      "Do not `npm i -g @smithery/cli` or `smithery mcp add/search`. Connect servers from Mokun's Connectors catalog, then `enable_mcp_server`. Calls are `mcp_<server>_<tool>`."
    );
  }
  if (need.claudeTools || need.mcpDialect) {
    sections.push(
      "Only tools on this request are callable. If the skill needs an MCP server that is not loaded, " +
        "call `enable_mcp_server` rather than inventing a call or narrating the step."
    );
  }
  return sections.join("\n");
}
