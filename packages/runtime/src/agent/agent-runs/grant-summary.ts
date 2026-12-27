/**
 * An agent's grants for the permission editor: one sentence in the client's
 * language and the rules grouped by section. The rules are the existing grammar
 * (`permissions/permission-rules.ts`), read back — nothing is stored here.
 */

import { type ParsedPermissionRule } from "../../permissions/permission-rules.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { parseMcpServerId } from "../../tools/mcp-tool-names.js";
import { claudeToolFamily } from "../../skills/skill-tool-vocabulary-map.js";
import { AGENT_GRANT_TEXT_DE } from "../../display-catalog/agent-grants-de.js";
import { AGENT_GRANT_TEXT_EN } from "../../display-catalog/agent-grants-en.js";
import { AGENT_GRANT_TEXT_ES } from "../../display-catalog/agent-grants-es.js";
import { AGENT_GRANT_TEXT_FR } from "../../display-catalog/agent-grants-fr.js";
import { AGENT_GRANT_TEXT_JA } from "../../display-catalog/agent-grants-ja.js";
import { AGENT_GRANT_TEXT_ZH_HANS } from "../../display-catalog/agent-grants-zh-hans.js";
import type { AgentGrantWords } from "../../display-catalog/agent-grant-text-types.js";
import { resolveDisplayLocale, type DisplayLocale } from "../../utils/display-locale.js";
import { grantLabelIn, serverDisplay } from "./grant-label.js";
import type { AgentToolAccess, PermissionCatalogFamilyWire } from "./permission-catalog.js";

const TEXT: { readonly [L in DisplayLocale]: AgentGrantWords } = {
  en: AGENT_GRANT_TEXT_EN,
  de: AGENT_GRANT_TEXT_DE,
  es: AGENT_GRANT_TEXT_ES,
  fr: AGENT_GRANT_TEXT_FR,
  ja: AGENT_GRANT_TEXT_JA,
  "zh-Hans": AGENT_GRANT_TEXT_ZH_HANS
};

export type GrantSection = "connections" | "files" | "web" | "commands" | "other";
export type GrantFamily = PermissionCatalogFamilyWire["id"] | "server" | "other";

export interface GrantItemWire {
  rule: string;
  section: GrantSection;
  family: GrantFamily;
  /** Absent for a rule the catalog has no class for (server-wide, unreadable). */
  access?: AgentToolAccess;
  /** What the rule allows, in the client's language. */
  label: string;
  /** The folder glob, domain, command or server the rule is limited to. */
  subject?: string;
  /** A command rule with a wildcard or prefix: it covers more than `subject` spells. */
  pattern?: true;
  /** The rule does not parse: the engine ignores it, so it allows nothing. */
  unreadable?: true;
  /** The connection's name segment (`mcpNameSegment` of its id), for a connection rule. */
  serverId?: string;
}

const SECTION_OF: Record<GrantFamily, GrantSection> = {
  files_read: "files",
  files_write: "files",
  files_delete: "files",
  web_search: "web",
  web_fetch: "web",
  browser: "web",
  shell: "commands",
  server: "connections",
  other: "other"
};

const ACCESS_OF: Partial<Record<GrantFamily, AgentToolAccess>> = {
  files_read: "read",
  files_write: "write",
  files_delete: "delete",
  web_search: "read",
  web_fetch: "read",
  browser: "write",
  shell: "write"
};

const SHELL_TOOLS = new Set(claudeToolFamily("Bash") ?? []);
const READ_TOOLS = new Set(claudeToolFamily("Read") ?? []);
const WRITE_TOOLS = new Set(
  (claudeToolFamily("Edit") ?? []).filter((tool) => tool !== "workspace_delete")
);

/** The family of a tool set; Grep / Glob / LS read, and a bare create writes. */
export function familyOfTools(
  tools: readonly string[],
  mcpServer: string | undefined
): GrantFamily {
  if (mcpServer !== undefined) return "server";
  if (tools.some((tool) => SHELL_TOOLS.has(tool))) return "shell";
  if (tools.some((tool) => WRITE_TOOLS.has(tool))) return "files_write";
  if (tools.includes("workspace_delete")) return "files_delete";
  if (tools.some((tool) => READ_TOOLS.has(tool))) return "files_read";
  if (tools.includes("web_search")) return "web_search";
  if (tools.includes("web_fetch")) return "web_fetch";
  if (tools.includes("browser")) return "browser";
  return "other";
}

function isCommandPattern(rule: ParsedPermissionRule): boolean {
  const pattern = rule.pattern;
  return pattern?.kind === "command" && Boolean(pattern.prefix || pattern.wildcard);
}

function familyOf(rule: ParsedPermissionRule): GrantFamily {
  return familyOfTools(rule.tools, rule.mcpServer);
}

function subjectOf(rule: ParsedPermissionRule): string | undefined {
  if (rule.mcpServer !== undefined) return serverDisplay(rule.mcpServer);
  const pattern = rule.pattern;
  if (pattern?.kind === "path") return pattern.glob;
  if (pattern?.kind === "domain")
    return pattern.port ? `${pattern.host}:${pattern.port}` : pattern.host;
  return pattern?.kind === "command" ? pattern.value : undefined;
}

export function describeGrantItems(
  grants: readonly string[],
  locale: DisplayLocale
): GrantItemWire[] {
  return grants.map((raw): GrantItemWire => {
    const parsed = parsePermissionRule(raw, "allow", "session");
    const family = parsed ? familyOf(parsed) : "other";
    const subject = parsed ? subjectOf(parsed) : undefined;
    const access = ACCESS_OF[family];
    return {
      rule: raw,
      section: SECTION_OF[family],
      family,
      ...(access ? { access } : {}),
      label: grantLabelIn(raw, locale),
      ...(subject ? { subject } : {}),
      ...(parsed && isCommandPattern(parsed) ? { pattern: true as const } : {}),
      ...(parsed ? {} : { unreadable: true as const }),
      ...(parsed?.mcpServer !== undefined ? { serverId: parsed.mcpServer } : {})
    };
  });
}

/**
 * Names shown in a clause.
 * @provenance cap
 */
const CLAUSE_NAMES_MAX = 3;

function joinList(words: AgentGrantWords, parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(words.separator)}${words.lastSeparator}${parts[parts.length - 1]}`;
}

/** One clause per family: the "any" form when some rule is unlimited, else the named places. */
function clauseOf(
  words: AgentGrantWords,
  items: readonly GrantItemWire[],
  forms: { any: string; named: string }
): string {
  const subjects = [...new Set(items.map((item) => item.subject))];
  if (subjects.includes(undefined)) return forms.any;
  const names = subjects.filter((s): s is string => s !== undefined);
  const shown = names.slice(0, CLAUSE_NAMES_MAX).join(words.separator);
  const listed = names.length > CLAUSE_NAMES_MAX ? `${shown}…` : shown;
  return forms.named.replace("{names}", () => listed);
}

export function summarizeGrantItems(
  items: readonly GrantItemWire[],
  words: AgentGrantWords
): string {
  if (items.length === 0) return words.none;
  const of = (family: GrantFamily) => items.filter((item) => item.family === family);
  const forms: Array<[GrantFamily, string, string]> = [
    ["files_read", words.readAny, words.readIn],
    ["files_write", words.editAny, words.editIn],
    ["files_delete", words.deleteAny, words.deleteIn],
    ["web_search", words.searchWeb, words.searchWeb],
    ["web_fetch", words.fetchAny, words.fetchFrom],
    ["browser", words.browserAny, words.browserOn],
    ["shell", words.shellAny, words.shellRun]
  ];
  const clauses = forms
    .filter(([family]) => of(family).length > 0)
    .map(([family, any, named]) => clauseOf(words, of(family), { any, named }));
  const servers = [
    ...new Set(of("server").flatMap((item) => (item.subject !== undefined ? [item.subject] : [])))
  ];
  if (servers.length > 0)
    clauses.push(words.useServers.replace("{names}", () => joinList(words, servers)));
  // A rule with no class (an allowed tool by name) still allows something: never summarised as nothing.
  if (of("other").some((item) => !item.unreadable)) clauses.push(words.useOther);
  return clauses.length === 0
    ? words.none
    : words.frame.replace("{clauses}", () => joinList(words, clauses));
}

export interface AgentGrantsDescription {
  summary: string;
  items: GrantItemWire[];
}

export function describeAgentGrants(
  grants: readonly string[],
  locale?: unknown
): AgentGrantsDescription {
  const resolved = resolveDisplayLocale(locale);
  const items = describeGrantItems(grants, resolved);
  return { summary: summarizeGrantItems(items, TEXT[resolved]), items };
}

/**
 * A grant without its arguments, for a client that must not read paths or
 * commands (the phone): "Run a command", "Edit files", "Use Notion".
 */
export function grantKindLabel(rule: string, locale?: unknown): string {
  const words = TEXT[resolveDisplayLocale(locale)];
  const parsed = parsePermissionRule(rule, "allow", "session");
  return kindLabel(words, parsed ? familyOf(parsed) : "other", parsed?.mcpServer);
}

/** {@link grantKindLabel} for a tool call by its Mokun tool name (`mcp_<server>_<tool>` included). */
export function toolKindLabel(toolName: string | undefined, locale?: unknown): string {
  const words = TEXT[resolveDisplayLocale(locale)];
  const server = toolName ? (parseMcpServerId(toolName) ?? undefined) : undefined;
  return kindLabel(words, familyOfTools(toolName ? [toolName] : [], server), server);
}

function kindLabel(
  words: AgentGrantWords,
  family: GrantFamily,
  server: string | undefined
): string {
  switch (family) {
    case "files_read":
      return words.kindRead;
    case "files_write":
      return words.kindEdit;
    case "files_delete":
      return words.kindDelete;
    case "web_search":
      return words.kindSearch;
    case "web_fetch":
      return words.kindFetch;
    case "browser":
      return words.kindBrowser;
    case "shell":
      return words.kindShell;
    case "server":
      return words.kindServer.replace("{names}", () => serverDisplay(server ?? ""));
    default:
      return words.kindOther;
  }
}
