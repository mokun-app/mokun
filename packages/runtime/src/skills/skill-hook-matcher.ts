/**
 * Claude hook `matcher` → the Mokun tools a skill hook fires on, or an
 * explicit "unsupported".
 *
 * Claude matchers are regexes over Claude tool names. A skill hook fires only
 * on a projection Mokun can state exactly, and the consent question and the
 * skill notice show that projection next to the declared matcher:
 *
 *  - Claude names of a shell command, a file create or an in-place edit
 *    (`Bash`, `Write`, `Edit` and their multi-edit / patch aliases, as the
 *    vocabulary maps them) → the Mokun tools performing the same invocation
 *    (`hookInvocationTools`, derived from the tool-effects registry);
 *  - `Read` and `Grep` → `workspace_read` and `workspace_search`;
 *  - a Mokun tool name → itself (a legacy name reached only through a code
 *    frontdoor that also does other things is unsupported — name the frontdoor);
 *  - MCP tools: `mcp__server__tool` → exactly that tool, `mcp__server__.*` /
 *    `mcp__server__prefix.*` → that server's tools, bounded by the EXACT server
 *    id (a server `github_enterprise` is not `github`); the Mokun spelling
 *    `mcp_server_tool` / `mcp_server_.*` works the same way;
 *  - alternations, `^…$` anchors, `(…)` groups and `Name.*` prefixes over those.
 *
 * Every other Claude tool name (reading or task aliases such as `NotebookRead`,
 * `BashOutput`, `KillShell`, `TodoWrite`) has no exact Mokun hook equivalent
 * and is unsupported, as is any other regex: the entry does not run, and the
 * notice says so. A matcher that silently never matches — or silently matches
 * far more than declared — is exactly what this module exists to prevent.
 */

import { mokunMcpServerName } from "./plugin-mcp-name.js";
import {
  joinedPhrase,
  phrase,
  renderBasePhrase,
  textPhrase
} from "../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import {
  BUILTIN_TOOL_NAMES,
  HOOK_INVOCATION_TARGETS,
  hookInvocationTools,
  isBuiltinToolName
} from "./skill-tool-capabilities.js";
import {
  KNOWN_FOREIGN_TOOL_NAMES,
  normalizeDeclaredToolName
} from "./skill-tool-vocabulary-declared.js";
import { codeFrontdoorForLegacyTool } from "./skill-tool-vocabulary-map.js";

/** Tools of one MCP server whose (server-native) name starts with `toolPrefix`. */
export interface SkillHookMcpScope {
  server: string;
  toolPrefix: string;
}

/** What a tool-event skill hook fires on: exact Mokun tool names + MCP server scopes. */
export interface SkillHookToolMatch {
  tools: string[];
  mcp: SkillHookMcpScope[];
}

export type SkillHookMatcherTranslation =
  { supported: true; match?: SkillHookToolMatch } | { supported: false; reason: string };

const HOOK_SCOPE_HINT =
  "hooks match only shell commands, file creates, in-place edits, `Read`, `Grep`, MCP tool names and Mokun tool names";

/** Only these two names mean the whole read or search tool; their aliases name a narrower one. */
const WHOLE_READ_TOOLS: ReadonlyMap<string, string> = new Map([
  ["workspace_read", "Read"],
  ["workspace_search", "Grep"]
]);

function isHookableClaudeName(name: string): boolean {
  const canonical = normalizeDeclaredToolName(name);
  if ((WHOLE_READ_TOOLS.get(canonical) ?? name) !== name) return false;
  return canonical !== name && HOOK_INVOCATION_TARGETS.has(canonical);
}

const PLAIN_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;
const NAME_PREFIX_RE = /^([A-Za-z][A-Za-z0-9_-]*)\.\*$/;
const SERVER = "[A-Za-z0-9-]+(?:_[A-Za-z0-9-]+)*";
const CLAUDE_MCP_RE = new RegExp(`^mcp__(${SERVER})__(.*)$`);
/** Mokun spelling, whole server: `mcp_<server>_.*` (the server id may contain `_`). */
const MOKUN_MCP_SERVER_RE = /^mcp_([A-Za-z0-9_-]+?)_(?:\.\*|\*)$/;
const MOKUN_MCP_TOOL_RE = /^mcp_[A-Za-z0-9-]+_[A-Za-z0-9_-]+$/;
const TOOL_NAME_RE = /^[A-Za-z0-9_-]+$/;
const TOOL_PREFIX_RE = /^([A-Za-z0-9_-]*)(?:\.\*|\*)$/;

type Resolved = { tools: string[]; mcp: SkillHookMcpScope[] } | { reason: string };

function unsupported(reason: string): { reason: string } {
  return { reason };
}

function claudeTools(name: string): string[] {
  return [...hookInvocationTools(normalizeDeclaredToolName(name), true)];
}

/** One plain token: an allowed Claude name or a Mokun tool name. */
function resolveName(token: string): Resolved {
  if (isHookableClaudeName(token)) return { tools: claudeTools(token), mcp: [] };
  if (isBuiltinToolName(token)) {
    const frontdoor = codeFrontdoorForLegacyTool(token);
    if (frontdoor) {
      return unsupported(
        `\`${token}\` is reached through \`${frontdoor}\` in code mode, which also does other things — match \`${frontdoor}\` explicitly`
      );
    }
    return { tools: [token], mcp: [] };
  }
  if (KNOWN_FOREIGN_TOOL_NAMES.includes(token) || normalizeDeclaredToolName(token) !== token) {
    return unsupported(`\`${token}\` has no exact Mokun hook equivalent (${HOOK_SCOPE_HINT})`);
  }
  return unsupported(`\`${token}\` names no Mokun tool (${HOOK_SCOPE_HINT})`);
}

/** `Name.*` — Claude matchers are case-sensitive regexes: `Bash.*` also covers `BashOutput`. */
function resolvePrefix(prefix: string, alt: string): Resolved {
  const tools = new Set<string>();
  for (const name of KNOWN_FOREIGN_TOOL_NAMES) {
    if (!name.startsWith(prefix)) continue;
    if (!isHookableClaudeName(name)) {
      return unsupported(
        `\`${alt}\` also covers \`${name}\`, which has no exact Mokun hook equivalent (${HOOK_SCOPE_HINT})`
      );
    }
    for (const tool of claudeTools(name)) tools.add(tool);
  }
  for (const name of BUILTIN_TOOL_NAMES) {
    if (name.startsWith(prefix) && !codeFrontdoorForLegacyTool(name)) tools.add(name);
  }
  return tools.size > 0
    ? { tools: [...tools], mcp: [] }
    : unsupported(`\`${alt}\` names no Mokun tool (${HOOK_SCOPE_HINT})`);
}

/** The tool part of `mcp__server__<tool>`. */
function resolveMcpTool(server: string, toolPart: string, alt: string): Resolved {
  if (!toolPart) {
    return unsupported(
      `\`${alt}\` names no tool — use \`mcp__${server}__.*\` for every tool of that server`
    );
  }
  const prefix = TOOL_PREFIX_RE.exec(toolPart);
  if (prefix) return { tools: [], mcp: [{ server, toolPrefix: prefix[1]! }] };
  if (TOOL_NAME_RE.test(toolPart)) return { tools: [`mcp_${server}_${toolPart}`], mcp: [] };
  return unsupported(`matcher \`${alt}\` is a regex Mokun cannot translate`);
}

function resolveAlternative(alt: string): Resolved {
  const claudeMcp = CLAUDE_MCP_RE.exec(alt);
  if (claudeMcp) return resolveMcpTool(mokunMcpServerName(claudeMcp[1]!), claudeMcp[2]!, alt);
  const mokunServer = MOKUN_MCP_SERVER_RE.exec(alt);
  if (mokunServer) return { tools: [], mcp: [{ server: mokunServer[1]!, toolPrefix: "" }] };
  if (MOKUN_MCP_TOOL_RE.test(alt)) return { tools: [alt], mcp: [] };
  const prefix = NAME_PREFIX_RE.exec(alt);
  if (prefix) return resolvePrefix(prefix[1]!, alt);
  if (PLAIN_NAME_RE.test(alt)) return resolveName(alt);
  return unsupported(`matcher \`${alt}\` is a regex Mokun cannot translate`);
}

function stripAnchors(value: string): string {
  return value.trim().replace(/^\^/, "").replace(/\$$/, "").trim();
}

/** `(a|b)` / `(?:a|b)` wrapping the whole matcher → `a|b`. */
function unwrapGroup(value: string): string {
  const match = /^\((?:\?:)?([^()]*)\)$/.exec(value);
  return match ? match[1]! : value;
}

/** Whether the author named Mokun's own tools, so the script expects Mokun's names and fields. */
export function matcherNamesMokunTools(matcher: string | undefined): boolean {
  return unwrapGroup(stripAnchors(matcher ?? ""))
    .split(/[|,]/)
    .map(stripAnchors)
    .some((alt) => isBuiltinToolName(alt) || /^mcp_(?!_)/.test(alt));
}

/** Translate one declared tool-event matcher; undefined / `*` / `.*` match all tools. */
export function translateSkillHookToolMatcher(
  matcher: string | undefined
): SkillHookMatcherTranslation {
  const raw = matcher?.trim() ?? "";
  if (!raw || raw === "*" || raw === ".*" || raw === "^.*$") return { supported: true };
  const tools = new Set<string>();
  const mcp: SkillHookMcpScope[] = [];
  for (const alt of unwrapGroup(stripAnchors(raw)).split(/[|,]/).map(stripAnchors)) {
    const resolved = resolveAlternative(alt);
    if ("reason" in resolved) return { supported: false, reason: resolved.reason };
    for (const tool of resolved.tools) tools.add(tool);
    for (const scope of resolved.mcp) {
      if (!mcp.some((s) => s.server === scope.server && s.toolPrefix === scope.toolPrefix)) {
        mcp.push(scope);
      }
    }
  }
  return { supported: true, match: { tools: [...tools], mcp } };
}

/** Human-readable projection for the consent question and the skill notice. */
export function describeSkillHookToolMatch(
  match: SkillHookToolMatch | undefined,
  /** How a name is shown (`displayCode` for Markdown); defaults to double quotes for MCP parts. */
  name?: (value: string) => string
): string {
  return renderBasePhrase(skillHookToolMatchPhrase(match, name));
}

/** {@link describeSkillHookToolMatch} as a catalog phrase (tool and server names are data). */
export function skillHookToolMatchPhrase(
  match: SkillHookToolMatch | undefined,
  name?: (value: string) => string
): DisplayPhrase {
  if (!match) return phrase("ask.skill_hook.every_tool");
  const quote = name ?? ((value: string) => `"${value}"`);
  const parts: DisplayPhrase[] = [
    ...match.tools.map((tool) => textPhrase(name ? name(tool) : tool)),
    ...match.mcp.map((scope) =>
      scope.toolPrefix
        ? phrase("ask.skill_hook.mcp_prefix", {
            server: quote(scope.server),
            prefix: quote(scope.toolPrefix)
          })
        : phrase("ask.skill_hook.mcp_server", { server: quote(scope.server) })
    )
  ];
  const [first, ...rest] = parts;
  return first ? joinedPhrase("ask.layout.list", [first, ...rest]) : textPhrase("");
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The runner matcher (`ProjectHookRunner` evaluates it against the called
 * tool name): exact names as `a|b`, MCP scopes as an anchored regex whose
 * server boundary excludes every longer known server id sharing the prefix
 * (`mcp_github_` must not reach `mcp_github_enterprise_*`), mirroring
 * `parseMcpServerId`'s longest-known-id rule. Undefined = every tool.
 */
export function compileSkillHookToolMatcher(
  match: SkillHookToolMatch | undefined,
  knownMcpServerIds: Iterable<string> = []
): string | undefined {
  if (!match) return undefined;
  if (match.mcp.length === 0) return match.tools.join("|");
  const known = [...new Set(knownMcpServerIds)];
  const scopes = match.mcp.map(({ server, toolPrefix }) => {
    const longer = known
      .filter((id) => id !== server && id.startsWith(`${server}_`))
      .map((id) => `(?!${escapeRegex(id.slice(server.length + 1))}_)`)
      .join("");
    return `mcp_${escapeRegex(server)}_${longer}${escapeRegex(toolPrefix)}.*`;
  });
  return `^(?:${[...match.tools.map(escapeRegex), ...scopes].join("|")})$`;
}
