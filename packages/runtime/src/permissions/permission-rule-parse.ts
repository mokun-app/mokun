/**
 * Reading a rule's text into a `ParsedPermissionRule`, and the rule text a
 * "remember" answer writes.
 */
import path from "node:path";
import {
  parseShellRuleArgument,
  shellAllowSegments,
  shellSegmentMatchesAllowRule
} from "./shell-rule-match.js";
import { parseMcpRule, resolveRuleName, ruleTools } from "./permission-rule-names.js";
import { claudeToolFamily } from "../skills/skill-tool-vocabulary-map.js";
import { EDIT_FAMILY_NAMES } from "../skills/skill-tool-vocabulary-map.js";
import { isUnresolvableHomeForm } from "../tools/approval/permission-path-match.js";
import { canonicalHost, isLoopbackHost } from "./browser-rule-match.js";
import { isPublicSuffix, isLocalNetworkHost } from "../utils/public-suffix.js";
import type {
  PermissionRuleDecision,
  PermissionRuleSource,
  ParsedPermissionRule
} from "./permission-rules.js";

const RULE_RE = /^([^()\s]+)(?:\((.*)\))?$/s;

/** Why a rule text is no rule: unreadable, or an allow for a suffix shared by many owners. */
export type PermissionRuleRejection = "malformed" | "public-suffix";

function shellCommandRule(
  raw: string,
  decision: PermissionRuleDecision,
  source: PermissionRuleSource,
  tools: readonly string[],
  argument: string
): ParsedPermissionRule | "malformed" {
  const command = parseShellRuleArgument(argument, decision !== "allow");
  if (!command) return "malformed";
  return {
    raw,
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

/** The rule of a `domain:` / `file:` / `chrome-…:` / `control:` argument; undefined for any other. */
function prefixedArgumentRule(
  text: string,
  decision: PermissionRuleDecision,
  source: PermissionRuleSource,
  tools: readonly string[],
  argument: string
): ParsedPermissionRule | PermissionRuleRejection | undefined {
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
  return undefined;
}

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
    return shellCommandRule(text, decision, source, tools, argument);
  }
  const prefixed = prefixedArgumentRule(text, decision, source, tools, argument);
  if (prefixed !== undefined) return prefixed;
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
 * a command no single rule can grant: empty, a chain (`a && b` or two lines,
 * judged per segment), a redirect to a file or a nested shell.
 */
export function exactShellRule(command: string): string | undefined {
  const text = command.trim().replace(/\s+/g, " ");
  // Segmented before the whitespace collapses: a newline ends a command.
  if (!text || shellAllowSegments(command.trim())?.length !== 1) return undefined;
  const rule = `Bash(${text.replace(/\*/g, "\\*")})`;
  const pattern = parsePermissionRule(rule, "allow", "session")?.pattern;
  if (pattern?.kind !== "command" || pattern.prefix || pattern.wildcard) return undefined;
  const segments = shellAllowSegments(text);
  return segments?.length === 1 && shellSegmentMatchesAllowRule(segments[0]!, pattern)
    ? rule
    : undefined;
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
