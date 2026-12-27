/**
 * One edit of an agent's grants in the editor's own terms (a connection's
 * tool or server-wide rule, a folder, web search, a website, a command, a raw
 * rule) and the rules that result. The single owner of the mapping between
 * editor controls and rules: a connection is its individual tool rules or its
 * server-wide rule, nothing in between; a folder level is the Read / Edit /
 * Delete rules of its path; a path is written in the rule grammar's own
 * spelling (`//abs/dir/**`).
 */

import { WEB_FETCH_RULE, WEB_SEARCH_RULE } from "../../permissions/permission-rules.js";
import {
  exactShellRule,
  parsePermissionRule,
  permissionRuleIdentity
} from "../../permissions/permission-rule-parse.js";
import { mcpNameSegment } from "../../tools/mcp-tool-names.js";
import { classifyHostname } from "../../utils/host-address-class.js";
import { isPublicSuffix, isRegistrableHost } from "../../utils/public-suffix.js";
import { AGENT_GRANT_MAX_CHARS, AGENT_MAX_GRANTS } from "../sub-agent/agent-definition-fields.js";
import { familyOfTools } from "./grant-summary.js";
import { classifyGrant, folderOfGlob, type GrantFolderFamily } from "./grant-classify.js";
import { escapeRuleLiteral, literalRulePath } from "./dry-run.js";
import { globFolderProblem } from "./folder-scope.js";
import { AgentGrantRefusal } from "./grant-refusal.js";
import type { GrantFolderLevel } from "./grant-sections.js";
import type { PermissionCatalogServerWire } from "./permission-catalog.js";
import { trimTrailing } from "../../utils/char-trim.js";

export type AgentGrantChange =
  | { kind: "tool"; server: string; tool: string; allowed: boolean }
  /** Sets or clears the server-wide rule ("all tools"); setting it replaces the server's tool rules. */
  | { kind: "serverWide"; server: string; on: boolean }
  /** Removes every rule of the connection. */
  | { kind: "removeServer"; server: string }
  | { kind: "folder"; path: string; level: GrantFolderLevel | null }
  | { kind: "webSearch"; on: boolean }
  | { kind: "domain"; mode: "fetch" | "browser"; host?: string; add: boolean }
  /** One command, meant literally: adding writes the exact rule, removing takes away its row. */
  | { kind: "command"; text: string; add: boolean }
  /** A command rule in the rule grammar, where `*` and `:*` are wildcards. */
  | { kind: "commandPattern"; text: string; add: boolean }
  | { kind: "removeRule"; rule: string }
  | { kind: "addRules"; rules: string[] };

const FOLDER_RULES: Record<GrantFolderLevel, ReadonlyArray<[GrantFolderFamily, string]>> = {
  read: [["files_read", "Read"]],
  readWrite: [
    ["files_read", "Read"],
    ["files_write", "Edit"]
  ],
  delete: [
    ["files_read", "Read"],
    ["files_write", "Edit"],
    ["files_delete", "Delete"]
  ]
};

const DOMAIN_RULE = { fetch: WEB_FETCH_RULE, browser: "browser" } as const;

function findServer(
  catalog: readonly PermissionCatalogServerWire[],
  server: string
): PermissionCatalogServerWire | undefined {
  const segment = mcpNameSegment(server);
  return catalog.find((entry) => entry.id === server || mcpNameSegment(entry.id) === segment);
}

const ruleOfServerIs = (rule: string, segment: string): boolean => {
  const kind = classifyGrant(rule);
  return (kind.kind === "server" || kind.kind === "tool") && kind.segment === segment;
};

const isWideRuleOf = (rule: string, segment: string): boolean =>
  classifyGrant(rule).kind === "server" && ruleOfServerIs(rule, segment);

function knownServer(
  catalog: readonly PermissionCatalogServerWire[],
  grants: readonly string[],
  name: string
): { server: PermissionCatalogServerWire | undefined; segment: string } {
  const server = findServer(catalog, name);
  const segment = mcpNameSegment(server?.id ?? name);
  if (!server && !grants.some((rule) => ruleOfServerIs(rule, segment))) {
    throw new AgentGrantRefusal("not_a_connection", { name });
  }
  return { server, segment };
}

function editServerWide(
  grants: string[],
  change: Extract<AgentGrantChange, { kind: "serverWide" }>,
  catalog: readonly PermissionCatalogServerWire[]
): string[] {
  const { segment } = knownServer(catalog, grants, change.server);
  if (!change.on) return grants.filter((rule) => !isWideRuleOf(rule, segment));
  const kept = grants.filter((rule) => !ruleOfServerIs(rule, segment));
  return [...kept, `mcp__${segment}`];
}

function editRemoveServer(
  grants: string[],
  change: Extract<AgentGrantChange, { kind: "removeServer" }>,
  catalog: readonly PermissionCatalogServerWire[]
): string[] {
  const { segment } = knownServer(catalog, grants, change.server);
  return grants.filter((rule) => !ruleOfServerIs(rule, segment));
}

function editTool(
  grants: string[],
  change: Extract<AgentGrantChange, { kind: "tool" }>,
  catalog: readonly PermissionCatalogServerWire[]
): string[] {
  const { server, segment } = knownServer(catalog, grants, change.server);
  const raw = change.tool.startsWith(`mcp_${segment}_`)
    ? change.tool.slice(`mcp_${segment}_`.length)
    : change.tool;
  const bridged = `mcp_${segment}_${mcpNameSegment(raw)}`;
  const toolRule = `mcp__${segment}__${mcpNameSegment(raw)}`;
  const isThis = (rule: string) => {
    const kind = classifyGrant(rule);
    return kind.kind === "tool" && kind.segment === segment && kind.toolName === bridged;
  };
  const wide = grants.some((rule) => isWideRuleOf(rule, segment));
  if (change.allowed) {
    if (wide || grants.some(isThis)) return grants;
    if (!server?.tools.some((tool) => tool.name === bridged)) {
      throw server
        ? new AgentGrantRefusal("tool_not_of", { tool: change.tool, server: server.label })
        : new AgentGrantRefusal("tool_not_listed", { tool: change.tool });
    }
    return [...grants, toolRule];
  }
  if (!wide) return grants.filter((rule) => !isThis(rule));
  // Taking one tool out of a server-wide grant: every other listed tool is granted one by one.
  const others = (server?.tools ?? []).filter((tool) => tool.name !== bridged);
  return [
    ...grants.filter((rule) => !isWideRuleOf(rule, segment)),
    ...others.map((tool) => tool.rule)
  ];
}

/**
 * A folder as the text of its rule glob, every path escaped to match exactly
 * itself: absolute paths in the grammar's `//` spelling (`//C:/…` for a drive),
 * home paths as `~/…`, anything else relative to the workspace.
 */
function folderGlob(folderPath: string): string {
  const trimmed = trimTrailing(folderPath.trim().replace(/\\/g, "/"), "/");
  if (trimmed === "") throw new AgentGrantRefusal("folder_needs_path");
  if (trimmed === "~") throw new AgentGrantRefusal("folder_is_home");
  if (trimmed.startsWith("~/")) return `~/${escapeRuleLiteral(trimmed.slice(2))}/**`;
  if (trimmed.startsWith("/") || /^[A-Za-z]:\//u.test(trimmed)) {
    return `${literalRulePath(trimmed)}/**`;
  }
  return `${escapeRuleLiteral(trimmed.replace(/^\.\//u, ""))}/**`;
}

function editFolder(
  grants: string[],
  change: Extract<AgentGrantChange, { kind: "folder" }>
): string[] {
  const glob = folderGlob(change.path);
  const problem = change.level === null ? undefined : globFolderProblem(glob);
  if (problem) throw new AgentGrantRefusal(`folder_${problem}`);
  const wanted = folderOfGlob(glob) ?? change.path;
  const kept = grants.filter((rule) => {
    const kind = classifyGrant(rule);
    return !(kind.kind === "folder" && kind.path === wanted);
  });
  return change.level === null
    ? kept
    : [...kept, ...FOLDER_RULES[change.level].map(([, name]) => `${name}(${glob})`)];
}

function editAnySite(
  grants: string[],
  change: Extract<AgentGrantChange, { kind: "domain" }>
): string[] {
  const family = change.mode === "fetch" ? "web_fetch" : "browser";
  const isBare = (rule: string) => {
    const parsed = parsePermissionRule(rule, "allow", "session");
    return (
      parsed !== undefined &&
      parsed.mcpServer === undefined &&
      parsed.pattern === undefined &&
      familyOfTools(parsed.tools, undefined) === family
    );
  };
  if (!change.add) return grants.filter((rule) => !isBare(rule));
  return grants.some(isBare) ? grants : [...grants, DOMAIN_RULE[change.mode]];
}

/** `host[:port]` as the rule matcher reads it (lowercase, punycode, no root dot); undefined for text that is no host. */
function canonicalRuleHost(text: string): string | undefined {
  if (/[\s/()?#]/u.test(text)) return undefined;
  const kind = classifyGrant(`${WEB_FETCH_RULE}(domain:${text})`);
  return kind.kind === "domain" ? kind.host : undefined;
}

function editDomain(
  grants: string[],
  change: Extract<AgentGrantChange, { kind: "domain" }>
): string[] {
  // No host: the user chose "any website" — the bare rule. Never produced by suggestions or drafts.
  if (change.host === undefined || change.host.trim() === "") return editAnySite(grants, change);
  const host = canonicalRuleHost(change.host.trim());
  if (host === undefined) throw new AgentGrantRefusal("not_a_website", { host: change.host });
  const name = DOMAIN_RULE[change.mode];
  const isThis = (rule: string) => {
    const kind = classifyGrant(rule);
    return kind.kind === "domain" && kind.mode === change.mode && kind.host === host;
  };
  if (!change.add) return grants.filter((rule) => !isThis(rule));
  // The drafts' guard: one registrant's site only — no shared suffix, IP, private or metadata host.
  // This machine's own services are named by port (`localhost:5173`), since every one shares the name.
  const bare = host.replace(/:\d+$/u, "");
  if (classifyHostname(bare) === "loopback") {
    if (bare === host) throw new AgentGrantRefusal("local_needs_port", { host });
  } else if (isPublicSuffix(bare)) {
    throw new AgentGrantRefusal("shared_suffix", { host });
  } else if (!isRegistrableHost(bare)) {
    throw new AgentGrantRefusal("not_public_site", { host });
  }
  return grants.some(isThis) ? grants : [...grants, `${name}(domain:${host})`];
}

function commandText(change: { text: string }): string {
  const text = change.text.trim();
  if (text === "") throw new AgentGrantRefusal("command_empty");
  return text;
}

/** The command a rule's row shows; undefined for a rule that is no command rule. */
function shownCommand(rule: string): string | undefined {
  const kind = classifyGrant(rule);
  return kind.kind === "command" ? kind.text : undefined;
}

/**
 * Takes away the row showing `text`, every rule behind it. A text no row shows
 * is read as a rule's spelling (`git :*` is the row `git:*`).
 */
function removeCommand(grants: string[], text: string): string[] {
  const shown = grants.some((rule) => shownCommand(rule) === text)
    ? text
    : shownCommand(`Bash(${text})`);
  return shown === undefined ? grants : grants.filter((rule) => shownCommand(rule) !== shown);
}

const withRule = (grants: string[], rule: string): string[] => {
  const wanted = permissionRuleIdentity(rule);
  return grants.some((held) => permissionRuleIdentity(held) === wanted)
    ? grants
    : [...grants, rule];
};

function editCommand(
  grants: string[],
  change: Extract<AgentGrantChange, { kind: "command" }>
): string[] {
  const text = commandText(change);
  if (!change.add) return removeCommand(grants, text);
  const rule = exactShellRule(text);
  if (rule === undefined) {
    throw new AgentGrantRefusal("command_not_plain", { command: text });
  }
  return withRule(grants, rule);
}

function editCommandPattern(
  grants: string[],
  change: Extract<AgentGrantChange, { kind: "commandPattern" }>
): string[] {
  const text = commandText(change);
  const parsed = classifyGrant(`Bash(${text})`);
  if (parsed.kind !== "command") throw new AgentGrantRefusal("command_not_rule", { command: text });
  // `git :*` and `git:*` are one rule: compared by what the rule says, written in its canonical spelling.
  const rule = `Bash(${parsed.text})`;
  if (change.add) return withRule(grants, rule);
  const gone = permissionRuleIdentity(rule);
  return grants.filter((held) => permissionRuleIdentity(held) !== gone);
}

function editSearch(grants: string[], on: boolean): string[] {
  const isSearch = (rule: string) => classifyGrant(rule).kind === "search";
  if (!on) return grants.filter((rule) => !isSearch(rule));
  return grants.some(isSearch) ? grants : [...grants, WEB_SEARCH_RULE];
}

/** The grants after one editor change; throws an `AgentGrantRefusal` for a change that cannot be made. */
export function editAgentGrants(
  grants: readonly string[],
  change: AgentGrantChange,
  catalog: readonly PermissionCatalogServerWire[]
): string[] {
  const current = [...new Set(grants.map((rule) => rule.trim()).filter(Boolean))];
  let next: string[];
  switch (change.kind) {
    case "tool":
      next = editTool(current, change, catalog);
      break;
    case "serverWide":
      next = editServerWide(current, change, catalog);
      break;
    case "removeServer":
      next = editRemoveServer(current, change, catalog);
      break;
    case "folder":
      next = editFolder(current, change);
      break;
    case "webSearch":
      next = editSearch(current, change.on);
      break;
    case "domain":
      next = editDomain(current, change);
      break;
    case "command":
      next = editCommand(current, change);
      break;
    case "commandPattern":
      next = editCommandPattern(current, change);
      break;
    case "removeRule": {
      const gone = permissionRuleIdentity(change.rule);
      next = current.filter((rule) => permissionRuleIdentity(rule) !== gone);
      break;
    }
    case "addRules": {
      const added = change.rules.map((rule) => rule.trim()).filter(Boolean);
      const bad = added.find((rule) => !parsePermissionRule(rule, "allow", "session"));
      if (bad !== undefined) throw new AgentGrantRefusal("not_a_rule", { rule: bad });
      next = [...current, ...added];
      break;
    }
  }
  next = [...new Map(next.map((rule) => [permissionRuleIdentity(rule), rule])).values()];
  if (next.length > AGENT_MAX_GRANTS) {
    throw new AgentGrantRefusal("too_many_rules", { max: AGENT_MAX_GRANTS });
  }
  if (next.some((rule) => rule.length > AGENT_GRANT_MAX_CHARS)) {
    throw new AgentGrantRefusal("rule_too_long");
  }
  return next;
}
