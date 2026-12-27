/**
 * One reading of a grant rule for the permission editor: which control owns
 * it (a connection, a folder, web search, a website, a command) or that none
 * does. `grant-sections.ts` shows the answer and `grant-edit.ts` writes it, so
 * the mapping between rules and levels has exactly one place.
 */

import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { familyOfTools, type GrantFamily } from "./grant-summary.js";

export type GrantFolderFamily = "files_read" | "files_write" | "files_delete";

export type ClassifiedGrant =
  | { kind: "server"; segment: string }
  | { kind: "tool"; segment: string; toolName: string }
  | { kind: "folder"; family: GrantFolderFamily; path: string }
  | { kind: "search" }
  /** `host` is {@link ANY_WEBSITE} for the bare rule that allows every website. */
  | { kind: "domain"; mode: "fetch" | "browser"; host: string }
  /** `pattern`: the rule covers more than the one command `text` spells. */
  | { kind: "command"; text: string; pattern?: true }
  | { kind: "other" };

export const ANY_WEBSITE = "*";

const FOLDER_FAMILIES: ReadonlySet<GrantFamily> = new Set([
  "files_read",
  "files_write",
  "files_delete"
]);
const GLOB_SYNTAX = /[*?[\]{}]/;
/** A glob character written as a one-character class (`[*]`) names the character itself. */
const ESCAPED_SYNTAX = /\[([*?[\]{}])\]/g;

/**
 * The folder a rule glob names, keeping the scope the grammar gives it so two
 * folders never share an identity: `//abs/dir/**` → `/abs/dir`, `//C:/dir/**`
 * → `C:/dir`, `~/dir/**` → `~/dir`, and a workspace-relative `/dir/**` or
 * `dir/**` → `dir`. Undefined when the glob is more than a folder.
 */
export function folderOfGlob(glob: string): string | undefined {
  if (!glob.endsWith("/**")) return undefined;
  const raw = glob.slice(0, -3);
  const folder = /^\/\/[A-Za-z]:(?:\/|$)/u.test(raw)
    ? raw.slice(2)
    : raw.startsWith("//")
      ? raw.slice(1)
      : raw.startsWith("~/") || raw === "~"
        ? raw
        : raw.replace(/^\.\//u, "").replace(/^\//u, "");
  const literal = folder.replace(ESCAPED_SYNTAX, "$1");
  return folder === "" || GLOB_SYNTAX.test(folder.replace(ESCAPED_SYNTAX, ""))
    ? undefined
    : literal;
}

export function classifyGrant(raw: string): ClassifiedGrant {
  const rule = parsePermissionRule(raw, "allow", "session");
  if (!rule) return { kind: "other" };
  if (rule.mcpServer !== undefined) {
    return rule.mcpPrefix
      ? { kind: "server", segment: rule.mcpServer }
      : { kind: "tool", segment: rule.mcpServer, toolName: rule.tools[0] ?? "" };
  }
  const family = familyOfTools(rule.tools, undefined);
  const pattern = rule.pattern;
  if (FOLDER_FAMILIES.has(family) && pattern?.kind === "path") {
    const path = folderOfGlob(pattern.glob);
    return path ? { kind: "folder", family: family as GrantFolderFamily, path } : { kind: "other" };
  }
  if (family === "web_search") return pattern ? { kind: "other" } : { kind: "search" };
  if ((family === "web_fetch" || family === "browser") && !pattern) {
    return {
      kind: "domain",
      mode: family === "web_fetch" ? "fetch" : "browser",
      host: ANY_WEBSITE
    };
  }
  if ((family === "web_fetch" || family === "browser") && pattern?.kind === "domain") {
    if (pattern.control) return { kind: "other" };
    const host = pattern.port ? `${pattern.host}:${pattern.port}` : pattern.host;
    return { kind: "domain", mode: family === "web_fetch" ? "fetch" : "browser", host };
  }
  if (family === "shell" && pattern?.kind === "command") {
    return {
      kind: "command",
      text: pattern.prefix ? `${pattern.value}:*` : pattern.value,
      ...(pattern.prefix || pattern.wildcard ? { pattern: true as const } : {})
    };
  }
  return { kind: "other" };
}
