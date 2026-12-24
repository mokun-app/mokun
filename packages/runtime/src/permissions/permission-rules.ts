/**
 * Permission rules in the Claude Code syntax:
 * `Bash(npm test:*)`, `Read(./secrets/**)`, `Edit(src/**)`, `WebFetch(domain:example.com)`,
 * `browser(domain:example.com)` (navigation and clicks), `browser(control:example.com)`
 * (also typing, keys, scripts and workflows), `mcp__server__tool`, or a Mokun tool name with
 * an optional pattern.
 *
 * Evaluation is order-independent: `deny` beats `ask` beats `allow` among every
 * rule that matches the call.
 */

import path from "node:path";

import {
  claudeRestrictionFamily,
  claudeToolFamily,
  DELETE_TOOLS,
  EDIT_FAMILY_NAMES
} from "../skills/skill-tool-vocabulary.js";
import { isLocalNetworkHost, isPublicSuffix } from "../utils/public-suffix.js";
import { mcpNameSegment } from "../tools/mcp-tool-policy.js";
import { parseMcpRule, resolveRuleName, ruleTools } from "./permission-rule-names.js";
import {
  browserEngineMismatch,
  canonicalHost,
  domainRuleMatches,
  fileRuleMatches,
  isLoopbackHost
} from "./browser-rule-match.js";
import {
  parseShellRuleArgument,
  shellAllowSegments,
  shellCommandIsOpaque,
  shellCommandMatchesRestrictiveRule,
  shellRuleMatchesOnlyBySuffix,
  shellSegmentMatchesAllowRule
} from "./shell-rule-match.js";
import { pathRuleMatch } from "./permission-path-rule.js";
import { isUnresolvableHomeForm } from "../tools/approval/permission-path-match.js";

export { globToRegExp, pathGlobMatches } from "../tools/approval/permission-path-match.js";
export { deniedListingPredicate } from "./permission-path-rule.js";
export { extractPermissionFacts } from "./permission-facts.js";

export type PermissionRuleDecision = "allow" | "ask" | "deny";
export type PermissionRuleSource =
  "managed" | "user" | "project" | "local" | "claude-import" | "session";

export interface ParsedPermissionRule {
  raw: string;
  decision: PermissionRuleDecision;
  source: PermissionRuleSource;
  /** Mokun tool names the rule applies to; empty = MCP prefix rule. */
  tools: readonly string[];
  /** `mcp_<server>_` prefix for a server-wide MCP rule. */
  mcpPrefix?: string;
  /** Server id an MCP rule names (`mcp__github…` → `github`). */
  mcpServer?: string;
  pattern?:
    | { kind: "command"; value: string; prefix: boolean; wildcard?: true }
    | { kind: "path"; glob: string }
    | {
        kind: "domain";
        host: string;
        /** The port a rule names (`localhost:3000`); a loopback host needs one to be allowed. */
        port?: string;
        /** `browser(control:host)`: an allow rule that also covers acting on the page's content. */
        control?: true;
        /** `browser(chrome-domain:host)` / `chrome-control:`: the rule belongs to the user's own Chrome, an allow never covers the pane. */
        engine?: "chrome";
      }
    /** `browser(file:<dir>)`: local pages inside the directory, symlinks resolved. */
    | { kind: "file"; dir: string };
  /**
   * Set on the ask a deny / ask command rule turns into when the line is
   * opaque (`shellCommandIsOpaque`): the rule could not be checked, so it is
   * neither applied nor passed silently.
   */
  unverifiable?: boolean;
  /** Stands in for a deny / ask rule that could not be read (`permission-settings.ts`). */
  failClosed?: boolean;
  /** Read from a file the repository ships (`permission-settings.ts`). */
  shared?: true;
  /** In force while absent from its file (`permission-rule-floor.ts`). */
  kept?: true;
  /**
   * A deny / ask rule named `Edit` / `Write` / `MultiEdit` / `NotebookEdit`: it also covers
   * every call that writes files on THIS call's arguments (`PermissionCallFacts.writesFiles`),
   * not only the tools whose registry row always writes.
   */
  editFamily?: true;
}

/** What a call exposes to rule matching. */
export interface PermissionCallFacts {
  toolName: string;
  command?: string;
  /** Input written to a running shell task — it runs as commands. */
  stdin?: string;
  paths?: readonly string[];
  /**
   * Argument keys that hold a path-like value but are declared path-bearing
   * nowhere (an MCP tool's `filepath`). Their values are in `paths`, and no
   * allow rule passes the call: it asks.
   */
  undeclaredPathKeys?: readonly string[];
  /** Paths the call takes a file away from (a move's source): judged as a deletion too. */
  removedPaths?: readonly string[];
  /** This call writes files (the registry row resolved on its arguments). */
  writesFiles?: true;
  /**
   * The call's result lists files (a search, a directory listing) and the permission
   * plane drops listed entries under a denied path from it. A deny rule then does not
   * stop the call because its scope merely contains the denied path.
   */
  listsResults?: true;
  /**
   * Command lines a builtin that runs a fixed program (`git`, `gh`) executes for this call.
   * Shell deny / ask rules judge them like a command; an allow rule never covers them.
   */
  programCommands?: readonly string[];
  url?: string;
  /** Every page a `browser` call lands on (a batch's pages), when more than `url`. */
  urls?: readonly string[];
  /**
   * The call acts on a page's content (`browser` type / press / evaluate …).
   * A domain-scoped allow rule covers it only on a local dev host; elsewhere
   * it takes `browser(control:host)`. A deny / ask rule or an unscoped allow
   * matches it like any call.
   */
  textEntry?: boolean;
  /** The call opens a device on the user's network other than the page already open. */
  privateNavigation?: boolean;
  /** The `browser` call runs in the user's own Chrome: only an allow rule granted for that engine covers it. */
  engine?: "chrome";
  /**
   * The server that owns a bridged `mcp_*` tool, when the caller knows it.
   * Bridged names are `mcp_<server>_<tool>` and server ids may contain `_`,
   * so only this tells `github` from `github_enterprise`.
   */
  mcpServerId?: string;
}

/** Rule names for the network tools, in the grammar of the settings files. */
export const WEB_SEARCH_RULE = "WebSearch";
export const WEB_FETCH_RULE = "WebFetch";

const RULE_RE = /^([^()\s]+)(?:\((.*)\))?$/s;

export { resolveRuleName } from "./permission-rule-names.js";

/** Why a rule text is no rule: unreadable, or an allow for a suffix shared by many owners. */
export type PermissionRuleRejection = "malformed" | "public-suffix";

/** The rule, or why `raw` is not one (an unparseable text and a too-wide allow read differently). */
export function checkPermissionRule(
  raw: string,
  decision: PermissionRuleDecision,
  source: PermissionRuleSource
): ParsedPermissionRule | PermissionRuleRejection {
  const text = raw.trim();
  const match = RULE_RE.exec(text);
  if (!match) return "malformed";
  const written = match[1]!;
  const argument = match[2]?.trim();
  if (written.startsWith("mcp__"))
    return parseMcpRule(text, written, argument, decision, source) ?? "malformed";
  const name = resolveRuleName(written);
  // Allow rules of an unknown name stay readable (they grant nothing); a deny / ask rule
  // that names no tool is a rule the user believes holds, so it is rejected.
  if (name === undefined && (decision !== "allow" || !/^[A-Za-z0-9_-]+$/.test(written))) {
    return "malformed";
  }
  const tools = ruleTools(name ?? written, decision);
  const editFamily =
    decision !== "allow" && name !== undefined && EDIT_FAMILY_NAMES.has(name)
      ? { editFamily: true as const }
      : {};
  if (!argument) return { raw: text, decision, source, tools, ...editFamily };
  if (name === "WebFetch" || name === "web_fetch") {
    return domainRule(text, decision, source, tools, argument.replace(/^domain:/, ""), false);
  }
  if (tools.some((tool) => claudeToolFamily("Bash")?.includes(tool))) {
    const command = parseShellRuleArgument(argument, decision !== "allow");
    if (!command) return "malformed";
    return {
      raw: text,
      decision,
      source,
      tools,
      pattern: {
        kind: "command",
        value: command.value,
        prefix: command.prefix,
        ...(command.wildcard ? { wildcard: true as const } : {})
      }
    };
  }
  if (argument.startsWith("domain:")) {
    return domainRule(text, decision, source, tools, argument.slice("domain:".length), false);
  }
  if (argument.startsWith("file:") && tools.includes("browser")) {
    const dir = argument.slice("file:".length).trim();
    if (!path.isAbsolute(dir)) return "malformed";
    return {
      raw: text,
      decision,
      source,
      tools,
      pattern: { kind: "file", dir: path.resolve(dir) }
    };
  }
  if (argument.startsWith("chrome-domain:") && tools.includes("browser")) {
    return domainRule(
      text,
      decision,
      source,
      tools,
      argument.slice("chrome-domain:".length),
      false,
      "chrome"
    );
  }
  if (argument.startsWith("chrome-control:") && tools.includes("browser")) {
    return domainRule(
      text,
      decision,
      source,
      tools,
      argument.slice("chrome-control:".length),
      true,
      "chrome"
    );
  }
  if (argument.startsWith("control:") && tools.includes("browser")) {
    return domainRule(text, decision, source, tools, argument.slice("control:".length), true);
  }
  if (isUnresolvableHomeForm(argument)) return "malformed";
  return {
    raw: text,
    decision,
    source,
    tools,
    ...editFamily,
    pattern: { kind: "path", glob: argument }
  };
}

/** The settings-layer sentence for a rejected rule text. */
export function describeRuleRejection(reason: PermissionRuleRejection, raw: string): string {
  return reason === "public-suffix"
    ? `rule ${JSON.stringify(raw)} names a public suffix shared by many unrelated owners; name a registrable host instead (for example example.github.io)`
    : `unparseable rule ${JSON.stringify(raw)}`;
}

export function parsePermissionRule(
  raw: string,
  decision: PermissionRuleDecision,
  source: PermissionRuleSource
): ParsedPermissionRule | undefined {
  const checked = checkPermissionRule(raw, decision, source);
  return typeof checked === "string" ? undefined : checked;
}

/**
 * What a rule says, as text: two spellings of one rule (`git :*`, `git:*`) share
 * it, a literal `*` and a wildcard do not. An unreadable rule is its trimmed text.
 */
export function permissionRuleIdentity(raw: string): string {
  const rule = parsePermissionRule(raw, "allow", "session");
  if (!rule) return raw.trim();
  return JSON.stringify([rule.tools, rule.mcpPrefix, rule.mcpServer, rule.pattern]);
}

/**
 * The allow rule that covers exactly `command` and nothing broader: every `*`
 * is written `\*` (a literal star, never a wildcard) and the rule is checked to
 * read back as that one command and to be one the engine accepts. Undefined for
 * a command no single rule can grant: empty, a chain (`a && b` is judged per
 * segment), a redirect to a file or a nested shell.
 */
export function exactShellRule(command: string): string | undefined {
  const text = command.trim().replace(/\s+/g, " ");
  if (!text) return undefined;
  const rule = `Bash(${text.replace(/\*/g, "\\*")})`;
  const pattern = parsePermissionRule(rule, "allow", "session")?.pattern;
  if (pattern?.kind !== "command" || pattern.prefix || pattern.wildcard) return undefined;
  const segments = shellAllowSegments(text);
  return segments?.length === 1 && shellSegmentMatchesAllowRule(segments[0]!, pattern)
    ? rule
    : undefined;
}

const SHELL_RULE_TOOLS: ReadonlySet<string> = new Set(claudeToolFamily("Bash") ?? []);

/** Builtins a rule stands in for when its own content is unreadable: shell, file edits, network. */
export const UNREADABLE_RULE_TOOLS: readonly string[] = [
  ...new Set([
    ...(claudeToolFamily("Bash") ?? []),
    ...(claudeRestrictionFamily("Edit") ?? []),
    ...(claudeRestrictionFamily("WebFetch") ?? []),
    ...(claudeToolFamily("WebSearch") ?? []),
    "browser"
  ])
];

/**
 * MCP rules: the tool name must sit under `mcp_<server>_` AND, when the
 * owning server is known, be that server's. A server-wide ALLOW without that
 * fact does not match — `mcp_github_enterprise_x` may belong to another server.
 */
function mcpRuleMatches(rule: ParsedPermissionRule, facts: PermissionCallFacts): boolean {
  // A deny / ask rule folds case (`mcp__github` also stops a server id `GitHub`); an allow stays exact.
  const fold = rule.decision === "allow" ? (s: string) => s : (s: string) => s.toLowerCase();
  // A server-scoped allow on a harness tool (`enable_mcp_server`) passes only a call that names its server.
  if (rule.decision === "allow" && facts.mcpServerId === undefined && !rule.mcpPrefix) {
    if (rule.tools.some((tool) => !tool.startsWith("mcp_"))) return false;
  }
  if (facts.mcpServerId !== undefined && rule.mcpServer !== undefined) {
    if (fold(mcpNameSegment(facts.mcpServerId)) !== fold(rule.mcpServer)) return false;
  }
  if (rule.mcpPrefix) {
    if (!fold(facts.toolName).startsWith(fold(rule.mcpPrefix))) return false;
    return facts.mcpServerId !== undefined || rule.decision !== "allow";
  }
  return rule.tools.some((tool) => fold(tool) === fold(facts.toolName));
}

function isShellRule(rule: ParsedPermissionRule): boolean {
  return rule.tools.some((tool) => SHELL_RULE_TOOLS.has(tool));
}

/** `host` or `host:port` (a bracketed IPv6 literal keeps its brackets). */
function splitRuleHost(argument: string): { host: string; port?: string } {
  const named = /^(\[[0-9a-f:.]+\]|[^:[\]]+):(\d{1,5})$/i.exec(argument.trim());
  return named
    ? { host: canonicalHost(named[1]!), port: named[2]! }
    : { host: canonicalHost(argument) };
}

function domainRule(
  raw: string,
  decision: PermissionRuleDecision,
  source: PermissionRuleSource,
  tools: readonly string[],
  argument: string,
  control: boolean,
  engine?: "chrome"
): ParsedPermissionRule | PermissionRuleRejection {
  const { host, port } = splitRuleHost(argument);
  if (!host) return "malformed";
  // An allow for `com` or `github.io` would cover every unrelated site below it; deny / ask stay as written.
  if (decision === "allow" && isPublicSuffix(host) && !isLocalNetworkHost(host)) {
    return "public-suffix";
  }
  const pattern = {
    kind: "domain" as const,
    host,
    ...(port !== undefined ? { port } : {}),
    ...(control ? { control: true as const } : {}),
    ...(engine ? { engine } : {})
  };
  return { raw, decision, source, tools, pattern };
}

/**
 * The `host[:port]` a "remember" rule for `url` names: a loopback service by
 * its port (the effective one, so `http://localhost` is `localhost:80`), any
 * other host by name.
 */
export function ruleHostOf(url: URL): string {
  const host = canonicalHost(url.hostname);
  return isLoopbackHost(host)
    ? `${host}:${url.port || (url.protocol === "https:" ? "443" : "80")}`
    : host;
}

/**
 * The rule as it applies to a call: itself, or undefined when it does not match.
 * A deny rule that matches only because the call's scope contains the ruled place,
 * on a reader whose result is not filtered, asks instead of denying, marked
 * `unverifiable` like an opaque command.
 */
function matchedRule(
  rule: ParsedPermissionRule,
  facts: PermissionCallFacts,
  workspaceRoot: string,
  platform: NodeJS.Platform
): ParsedPermissionRule | undefined {
  const pattern = rule.pattern;
  // Stdin to a running shell runs as commands: shell deny / ask rules judge
  // it like a command line. It never satisfies an allow rule.
  if (facts.stdin !== undefined && isShellRule(rule)) {
    if (rule.decision === "allow") return undefined;
    if (!pattern) return rule;
    return pattern.kind === "command" &&
      shellCommandMatchesRestrictiveRule(facts.stdin, pattern, platform)
      ? rule
      : undefined;
  }
  // A builtin that runs a fixed program is judged by the command line it runs, by
  // a command rule only: a bare `Bash` rule is about the shell tools, and no
  // `Bash` allow rule grants another tool anything.
  if (facts.programCommands !== undefined && isShellRule(rule)) {
    return rule.decision !== "allow" &&
      pattern?.kind === "command" &&
      facts.programCommands.some((line) =>
        shellCommandMatchesRestrictiveRule(line, pattern, platform)
      )
      ? rule
      : undefined;
  }
  const toolMatches =
    rule.mcpServer !== undefined || rule.mcpPrefix !== undefined
      ? mcpRuleMatches(rule, facts)
      : rule.tools.includes(facts.toolName) ||
        (rule.editFamily === true && facts.writesFiles === true);
  if (!toolMatches) return undefined;
  if (rule.decision === "allow" && facts.undeclaredPathKeys?.length) return undefined;
  if (rule.decision === "allow" && browserEngineMismatch(rule, facts)) return undefined;
  if (!pattern) return rule;
  if (pattern.kind === "command") {
    if (facts.command === undefined) return undefined;
    if (rule.decision !== "allow") {
      return shellCommandMatchesRestrictiveRule(facts.command, pattern, platform)
        ? rule
        : undefined;
    }
    const segments = shellAllowSegments(facts.command);
    return segments !== undefined &&
      segments.every((segment) => shellSegmentMatchesAllowRule(segment, pattern))
      ? rule
      : undefined;
  }
  if (pattern.kind === "domain") {
    return domainRuleMatches(rule.decision, pattern, facts) ? rule : undefined;
  }
  if (pattern.kind === "file") {
    return fileRuleMatches(rule.decision, pattern.dir, facts) ? rule : undefined;
  }
  const kind = pathRuleMatch(rule, pattern.glob, facts, workspaceRoot, platform);
  if (kind === "direct") return rule;
  if (kind !== "scope") return undefined;
  // A call that writes names its places; a listing runs and is filtered after it ran, a
  // deny or ask rule below its scope withholding what lies there; any other reader of a
  // folder holding the ruled place cannot be checked, so the user answers.
  if (facts.writesFiles) return rule;
  if (facts.listsResults && rule.decision !== "allow") return undefined;
  if (rule.decision !== "deny") return rule;
  return { ...rule, decision: "ask", unverifiable: true };
}

const PRECEDENCE: Record<PermissionRuleDecision, number> = { deny: 3, ask: 2, allow: 1 };

/** Strongest matching rule (deny > ask > allow), or undefined. */
export function evaluatePermissionRules(
  rules: readonly ParsedPermissionRule[],
  facts: PermissionCallFacts,
  workspaceRoot: string,
  platform: NodeJS.Platform = process.platform
): ParsedPermissionRule | undefined {
  const decided = evaluateCallRules(rules, facts, workspaceRoot, platform);
  if (!facts.removedPaths?.length) return decided;
  const removal = evaluateCallRules(
    rules,
    { toolName: DELETE_TOOLS[0]!, paths: facts.removedPaths, writesFiles: true },
    workspaceRoot,
    platform
  );
  if (removal && removal.decision !== "allow") return removal;
  return decided?.decision === "allow" && removal === undefined ? undefined : decided;
}

function evaluateCallRules(
  rules: readonly ParsedPermissionRule[],
  facts: PermissionCallFacts,
  workspaceRoot: string,
  platform: NodeJS.Platform
): ParsedPermissionRule | undefined {
  let best: ParsedPermissionRule | undefined;
  for (const candidate of rules) {
    const rule = matchedRule(candidate, facts, workspaceRoot, platform);
    if (!rule) continue;
    if (!best || PRECEDENCE[rule.decision] > PRECEDENCE[best.decision]) best = rule;
    else if (
      best.decision === "allow" &&
      !best.pattern &&
      rule.decision === "allow" &&
      rule.pattern
    ) {
      best = rule;
    }
  }
  if (best && best.decision !== "allow") return best;
  const decided =
    uncheckableShellRestriction(rules, facts, platform) ??
    best ??
    coveringShellAllowRule(rules, facts);
  return facts.privateNavigation ? requireHostScopedAllow(decided) : decided;
}

/**
 * A device on the user's network is never opened on a blanket allow: only a
 * rule scoped to its host answers; anything else asks.
 */
function requireHostScopedAllow(
  decided: ParsedPermissionRule | undefined
): ParsedPermissionRule | undefined {
  if (decided?.decision !== "allow" || decided.pattern?.kind === "domain") return decided;
  return { ...decided, decision: "ask" };
}

/**
 * A deny / ask command rule cannot be matched against an opaque line
 * (`$cmd -rf ~`, `curl … | sh`, an open quote) — and must not be passed
 * silently either. The line asks, naming the strongest rule it could not check;
 * a settings ask always shows the dialog, in `full-auto` too.
 */
function uncheckableShellRestriction(
  rules: readonly ParsedPermissionRule[],
  facts: PermissionCallFacts,
  platform: NodeJS.Platform
): ParsedPermissionRule | undefined {
  const text = facts.stdin ?? facts.command;
  if (text === undefined) return undefined;
  const opaque = shellCommandIsOpaque(text);
  let strongest: ParsedPermissionRule | undefined;
  for (const rule of rules) {
    if (rule.decision === "allow" || rule.pattern?.kind !== "command") continue;
    const applies =
      facts.stdin !== undefined ? isShellRule(rule) : rule.tools.includes(facts.toolName);
    if (!applies) continue;
    // A rule whose words only appear behind an unknown wrapper or option is as
    // unverifiable as an opaque line.
    if (!opaque && !shellRuleMatchesOnlyBySuffix(text, rule.pattern, platform)) continue;
    if (!strongest || PRECEDENCE[rule.decision] > PRECEDENCE[strongest.decision]) strongest = rule;
  }
  if (!strongest) return undefined;
  return { ...strongest, decision: "ask", unverifiable: true };
}

/**
 * `npm test && npm run lint` under `Bash(npm test:*)` + `Bash(npm run lint:*)`:
 * no single rule covers the line, but every segment is covered by one of them.
 * Returns the rule covering the first segment as the representative match.
 */
function coveringShellAllowRule(
  rules: readonly ParsedPermissionRule[],
  facts: PermissionCallFacts
): ParsedPermissionRule | undefined {
  if (facts.command === undefined || facts.stdin !== undefined) return undefined;
  const allowRules = rules.filter(
    (rule) =>
      rule.decision === "allow" &&
      rule.pattern?.kind === "command" &&
      rule.tools.includes(facts.toolName)
  );
  if (allowRules.length < 2) return undefined;
  const segments = shellAllowSegments(facts.command);
  if (!segments) return undefined;
  let first: ParsedPermissionRule | undefined;
  for (const segment of segments) {
    const covering = allowRules.find(
      (rule) =>
        rule.pattern?.kind === "command" && shellSegmentMatchesAllowRule(segment, rule.pattern)
    );
    if (!covering) return undefined;
    first ??= covering;
  }
  return first;
}

/**
 * A repository cannot grant itself permissions: project, local and imported
 * `.claude/` files contribute `deny` / `ask` only; `allow` comes from the
 * user's own or managed settings.
 */
export function isAllowRuleTrusted(source: PermissionRuleSource): boolean {
  return source === "user" || source === "managed" || source === "session";
}
