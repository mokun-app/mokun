/**
 * Names in permission rules: which tool a `Name(...)` spells (Claude names in
 * any case, Mokun builtins, `mcp__server__tool` forms) and the tools it covers.
 */

import {
  CLAUDE_FAMILY_NAMES,
  CLAUDE_TOOL_VOCABULARY,
  claudeRestrictionFamily,
  claudeToolFamily,
  DELETE_TOOLS,
  EDIT_FAMILY_NAMES
} from "../skills/skill-tool-vocabulary-map.js";
import { BUILTIN_TOOL_NAMES } from "../skills/skill-tool-capabilities.js";
import { mcpNameSegment } from "../tools/mcp-tool-names.js";
import { TOOL_EFFECTS } from "../tools/tool-effects.js";
import type {
  ParsedPermissionRule,
  PermissionRuleDecision,
  PermissionRuleSource
} from "./permission-rules.js";

/**
 * Claude tool names with no Mokun counterpart (or one that takes no rule):
 * a rule naming one is readable and inert, not a typo.
 */
const CLAUDE_ONLY_RULE_NAMES = [
  "Agent",
  "BashOutput",
  "EnterPlanMode",
  "ExitPlanMode",
  "KillShell",
  "ListMcpResources",
  "ListMcpResourcesTool",
  "LSP",
  "Monitor",
  "NotebookRead",
  "ReadMcpResource",
  "ReadMcpResourceTool",
  "SendMessage",
  "Skill",
  "SlashCommand",
  "TaskCreate",
  "TaskGet",
  "TaskList",
  "TaskOutput",
  "TaskStop",
  "TaskUpdate",
  "ToolSearch",
  "Workflow"
];

/** Spellings that are another rule name (`Shell` and `PowerShell` run commands as `Bash` does). */
const RULE_NAME_ALIASES: Readonly<Record<string, string>> = {
  shell: "Bash",
  powershell: "Bash"
};

let knownRuleNames: ReadonlyMap<string, string> | undefined;

/** Lowercased → canonical spelling of every tool name a rule may use. */
function ruleNameTable(): ReadonlyMap<string, string> {
  if (knownRuleNames) return knownRuleNames;
  const table = new Map<string, string>();
  const names = [
    ...CLAUDE_FAMILY_NAMES,
    ...CLAUDE_TOOL_VOCABULARY.map(([claude]) => claude),
    ...CLAUDE_ONLY_RULE_NAMES,
    ...Object.keys(TOOL_EFFECTS),
    ...BUILTIN_TOOL_NAMES,
    "browser"
  ];
  for (const name of names) {
    const lower = name.toLowerCase();
    if (!table.has(lower) || name === lower || CLAUDE_FAMILY_NAMES.includes(name)) {
      table.set(lower, name);
    }
  }
  knownRuleNames = table;
  return table;
}

/**
 * The canonical tool name a rule's name spells, or undefined for a name that
 * matches nothing. Case does not matter (`bash(...)` is `Bash(...)`); an
 * unknown name must never parse into a rule that silently never fires.
 */
export function resolveRuleName(name: string): string | undefined {
  const lower = name.toLowerCase();
  const aliased = RULE_NAME_ALIASES[lower];
  return aliased ?? ruleNameTable().get(lower);
}

/**
 * The tools a rule name covers. Deletion is its own level: an allow grant
 * named `Edit` / `Write` covers edits but not `workspace_delete` (that takes
 * `Delete(...)`) and only the hand-picked workspace editors, while a deny /
 * ask rule keeps every tool that writes files so it never gets narrower.
 */
export function ruleTools(name: string, decision: PermissionRuleDecision): readonly string[] {
  if (CLAUDE_ONLY_RULE_NAMES.includes(name)) return [];
  const mapped = new Map(CLAUDE_TOOL_VOCABULARY).get(name);
  const own = claudeToolFamily(name) === undefined && mapped !== undefined ? [mapped] : [name];
  if (decision !== "allow") return claudeRestrictionFamily(name) ?? own;
  const family = claudeToolFamily(name) ?? own;
  return EDIT_FAMILY_NAMES.has(name)
    ? family.filter((tool) => !DELETE_TOOLS.includes(tool))
    : family;
}

/**
 * `mcp__server`, `mcp__server__*` (every tool of the server) or
 * `mcp__server__tool`. Names go through the bridge's own segment mapping, so a
 * server or tool id with `.` or `:` is the `_` form the bridged tool carries.
 */
export function parseMcpRule(
  text: string,
  name: string,
  argument: string | undefined,
  decision: PermissionRuleDecision,
  source: PermissionRuleSource
): ParsedPermissionRule | undefined {
  if (decision === "allow" && argument !== undefined && argument !== "*") return undefined;
  const parts = name.split("__").filter(Boolean); // mcp, server, tool?
  if (parts.length < 2 || parts[1]!.includes("*")) return undefined;
  const server = mcpNameSegment(parts[1]!);
  const tool = parts.slice(2).join("__");
  if (tool.replace(/^\*$/, "") === "") {
    return {
      raw: text,
      decision,
      source,
      tools: [],
      mcpPrefix: `mcp_${server}_`,
      mcpServer: server
    };
  }
  if (tool.includes("*")) return undefined;
  return {
    raw: text,
    decision,
    source,
    tools: [`mcp_${server}_${mcpNameSegment(tool)}`],
    mcpServer: server
  };
}
