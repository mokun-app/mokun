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
import { mokunMcpServerName } from "./plugin-mcp-name.js";
import type { SkillSurfaceMode } from "./skill-surface.js";
import { CLAUDE_TOOL_VOCABULARY, mokunToolForSurface } from "./skill-tool-vocabulary-map.js";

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
 * `mcp__plugin_asana_asana__create_task` names the server the plugin brought,
 * under the name Mokun gave it (`plugin-mcp-name.ts`).
 */
export function rewriteForeignMcpToolNames(text: string): string {
  if (!text || !text.includes("mcp__")) return text;
  return text.replace(
    /mcp__([a-zA-Z0-9-]+(?:_[a-zA-Z0-9-]+)*)__([a-zA-Z0-9_-]+)/g,
    (_, server: string, tool: string) => `mcp_${mokunMcpServerName(server)}_${tool}`
  );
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
      "`mcp__server__tool`→`mcp_server_tool` · `mcp__plugin_<plugin>_<server>__<tool>`→`mcp_<plugin>-<server>_<tool>`.",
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
