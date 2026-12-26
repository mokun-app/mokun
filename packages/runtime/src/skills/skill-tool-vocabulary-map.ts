/**
 * Which Mokun tool does the job of a foreign host's tool: the taught name
 * pairs, the tool families a permission rule names and the code frontdoors.
 */

import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { TOOL_PERMISSION_PATH_ARGUMENTS } from "../tools/tool-effects-path-arguments.js";
import { READ_TARGET_ARGUMENTS } from "../tools/tool-effects-read-targets.js";
import { permissionPathArgumentKeys } from "../tools/tool-effects-path-arguments.js";
import { PATH_NAMED_NON_PATH_ARGUMENTS } from "../tools/tool-effects-path-arguments.js";
import { EXTERNAL_READ_ARGUMENTS } from "../tools/tool-effects-path-arguments.js";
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
