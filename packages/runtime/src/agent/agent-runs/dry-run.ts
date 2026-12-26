/**
 * Dry run of an agent (the user starts it and watches): read-class tools
 * execute, write- and delete-class tools are answered with a marked simulated
 * result and recorded as "would do". One middleware at the single tool
 * execution boundary (`orchestrator/tool-executor.ts` composes the chain, a
 * sub-agent runs through the same chain), installed only for a scope that has
 * a session — a normal run passes through untouched.
 *
 * A builtin call is a read only when it is on the dry-run allowlist below AND
 * declared read-only (`toolCallDeclaredReadOnly`) or is a provably inspect-only
 * shell command; anything else is a write: a preview never runs project code,
 * never writes a cache, an index or memory. A bridged MCP tool has no class
 * Mokun can trust: the person watching answers per tool (`dry-run-mcp.ts`).
 */

import path from "node:path";

import { isReadOnlyShellCall } from "../../permissions/approval-mode.js";
import {
  evaluatePermissionRules,
  extractPermissionFacts,
  WEB_FETCH_RULE,
  WEB_SEARCH_RULE,
  type PermissionCallFacts
} from "../../permissions/permission-rules.js";
import { exactShellRule, parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { DELETE_TOOLS } from "../../skills/skill-tool-vocabulary-map.js";
import { claudeToolFamily } from "../../skills/skill-tool-vocabulary-map.js";
import { resolveEffectiveSessionToolName } from "../../tools/session-actions.js";
import { resolveEffectiveShellToolName } from "../../tools/shell/shell-task-actions.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import {
  DRY_RUN_OBSERVING_SHELL_HANDLERS,
  CHAT_CARD_TOOLS,
  DRY_RUN_READ_TOOLS,
  toolCallDeclaredReadOnly
} from "../../tools/tool-effects-read-only.js";
import { undeclaredPathArguments } from "../../tools/tool-effects-path-arguments.js";
import { extractCallTargetPaths } from "../../tools/tool-effects-read-targets.js";
import { type McpToolHint } from "../../tools/mcp-tool-policy.js";
import { mcpNameSegment, parseMcpRawToolName } from "../../tools/mcp-tool-names.js";
import { isRegistrableHost } from "../../utils/public-suffix.js";
import { truncate } from "../../utils/text-utils.js";
import { reportSimulatedResult } from "../../utils/tool-call-context.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { formatToolLabel } from "../presentation/formatters/tool-labels.js";
import { dryRunMcpCall, type DryRunMcpAsk } from "./dry-run-mcp.js";
import type { AgentToolAccess } from "./permission-catalog.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { ToolMiddleware } from "../tool-middleware.js";

/** The effect class of a builtin call, from Mokun's own registries. */
export type DryRunAccess = AgentToolAccess;

/** One tool call a dry run saw. */
export interface DryRunNote {
  tool: string;
  /** Absent for an MCP tool: nothing Mokun trusts classes it. */
  access?: DryRunAccess;
  /** Not run: the call was answered with the simulated result. */
  simulated: boolean;
  /** The person watching chose to skip this MCP call: no grant is proposed for it. */
  declined?: true;
  label: string;
  /** The grant rule that would cover this call; absent for a read that needs none. */
  rule?: string;
  argsSummary: string;
  /** The agent's grants already cover the call. */
  covered: boolean;
}

/** What the middleware needs from the scope it guards. */
export interface DryRunSession {
  workspaceRoot: string;
  /** The agent's grant rules (a call they cover needs no new one). */
  grants: readonly string[];
  mcpServerIdOf(toolName: string): string | undefined;
  /** What the server says about an MCP tool, for the question; information only. */
  mcpHintOf?(toolName: string): McpToolHint | undefined;
  /** Parks the question on the run's ask plane and resolves with the person's answer. */
  askMcp: DryRunMcpAsk;
  onCall(note: DryRunNote): void;
}

/** Orchestration tools whose effects arrive as their own (intercepted) tool calls. */
const PASS_THROUGH: ReadonlySet<string> = new Set(["spawn_subagent", "subagent_task"]);

export function dryRunAccess(toolName: string, argumentsJson: string): DryRunAccess {
  if (PASS_THROUGH.has(toolName)) return "read";
  if (isReadOnlyShellCall(toolName, argumentsJson)) return "read";
  const effective = resolveEffectiveSessionToolName(toolName, argumentsJson);
  if (CHAT_CARD_TOOLS.has(effective)) return "read";
  if (
    DRY_RUN_READ_TOOLS.has(toolName) &&
    toolCallDeclaredReadOnly(toolName, argumentsJson) &&
    (toolName !== "shell_task" ||
      DRY_RUN_OBSERVING_SHELL_HANDLERS.has(resolveEffectiveShellToolName(toolName, argumentsJson)))
  ) {
    return "read";
  }
  return DELETE_TOOLS.includes(toolName) ? "delete" : "write";
}

/** Lower-case host of a URL, or undefined when it does not parse. */
export function hostnameOf(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch (error) {
    noteSuppressedError("dry-run.hostnameOf", error, "probe");
    return undefined;
  }
}

/**
 * Characters that are syntax in a rule glob, written as a one-character class
 * so the rule names the file literally.
 */
const RULE_GLOB_SYNTAX = /[*?[\]{}]/g;

/** Path text as rule glob text that matches exactly it: every glob character is a one-character class. */
export function escapeRuleLiteral(text: string): string {
  return text
    .replace(/\\/g, "/")
    .replace(RULE_GLOB_SYNTAX, (ch) => (ch === "[" ? "[[]" : `[${ch}]`));
}

/**
 * An absolute path as the text of a rule glob that matches exactly it: `//` is
 * the grammar's spelling of an absolute path, a Windows drive path is `//C:/…`.
 */
export function literalRulePath(absolute: string): string {
  const literal = escapeRuleLiteral(absolute);
  return /^[A-Za-z]:\//u.test(literal) ? `//${literal}` : `/${literal}`;
}

/** Rule for exactly this file: `//` is the grammar's spelling of an absolute path. */
function fileRule(family: string, target: string, root: string): string {
  return `${family}(${literalRulePath(path.resolve(root, target))})`;
}

function insideRoot(target: string, root: string): boolean {
  const relative = path.relative(root, path.resolve(root, target));
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

const SHELL_TOOLS: readonly string[] = claudeToolFamily("Bash") ?? [];

/**
 * A bare rule for a shell tool would allow every command; `enable_mcp_server`
 * needs no rule (it asks nothing, the tools it loads are judged on their own).
 */
const neverBareRule = (toolName: string): boolean =>
  toolName === "enable_mcp_server" ||
  toolName.startsWith("shell_") ||
  SHELL_TOOLS.includes(toolName);

/**
 * The rule that covers a call, in the existing grammar. A read of something the
 * run always may read (a file inside its own folder, a tool with no
 * permission) has none; a simulated write has one naming exactly the file, page
 * or command (unknown tools by their bare name) — except a command no rule can
 * name exactly, which has none and stays uncovered.
 */
export function dryRunGrantRule(
  toolName: string,
  args: Record<string, unknown>,
  access: DryRunAccess,
  session: Pick<DryRunSession, "workspaceRoot" | "mcpServerIdOf">
): string | undefined {
  if (toolName.startsWith("mcp_")) {
    const server = session.mcpServerIdOf(toolName);
    const raw = server ? parseMcpRawToolName(toolName, server) : null;
    return server && raw ? `mcp__${mcpNameSegment(server)}__${mcpNameSegment(raw)}` : toolName;
  }
  const { workspaceRoot: root } = session;
  const target = extractCallTargetPaths(toolName, args)[0];
  if (target) {
    if (access === "read") {
      return insideRoot(target, root) ? undefined : fileRule("Read", target, root);
    }
    return fileRule(access === "delete" ? "Delete" : "Edit", target, root);
  }
  if (toolName === "web_search") return WEB_SEARCH_RULE;
  if (toolName === "web_fetch" || toolName === "browser") {
    const host = hostnameOf(args.url ?? (Array.isArray(args.urls) ? args.urls[0] : undefined));
    const name = toolName === "web_fetch" ? WEB_FETCH_RULE : "browser";
    // No rule at all for a bare TLD or a shared suffix: it would open every site below it.
    if (host && !isRegistrableHost(host)) return undefined;
    return host ? `${name}(domain:${host})` : name;
  }
  if (typeof args.command === "string" && access !== "read") {
    return exactShellRule(args.command);
  }
  if (access === "read" || neverBareRule(toolName)) return undefined;
  return toolName;
}

/**
 * The rule "Always allow" offers for a pending ask: the narrowest one that covers
 * this call (exact file, exact command, one domain, one MCP tool) or none. Never a
 * bare tool name for a tool that acts on a path, a command or a site — that rule
 * would allow every path, command or site from then on.
 */
export function alwaysAllowRule(
  toolName: string,
  argumentsJson: string,
  session: Pick<DryRunSession, "workspaceRoot" | "mcpServerIdOf">
): string | undefined {
  const args = parseNormalizedToolArguments(argumentsJson, { toolName });
  const rule = dryRunGrantRule(toolName, args, dryRunAccess(toolName, argumentsJson), session);
  if (rule === undefined || rule.includes("(") || rule.startsWith("mcp__")) return rule;
  if (toolName.startsWith("mcp_")) return undefined;
  const targeted =
    toolName === "web_fetch" ||
    toolName === "browser" ||
    typeof args.command === "string" ||
    typeof args.url === "string" ||
    extractCallTargetPaths(toolName, args).length > 0 ||
    undeclaredPathArguments(toolName, args).length > 0;
  return targeted ? undefined : rule;
}

/** The first of the call's arguments a person recognises, short. */
export function dryRunArgsSummary(args: Record<string, unknown>): string {
  for (const key of ["path", "paths", "command", "url", "urls", "query", "name", "text"]) {
    const value = args[key];
    const shown = Array.isArray(value) ? value.join(", ") : value;
    if (typeof shown === "string" && shown.trim()) return truncate(shown.trim(), SUMMARY_MAX_CHARS);
  }
  return "";
}

/**
 * Characters of an argument summary.
 * @provenance cap
 */
const SUMMARY_MAX_CHARS = 160;

function coveredBy(
  grants: readonly string[],
  facts: PermissionCallFacts,
  session: Pick<DryRunSession, "workspaceRoot" | "mcpServerIdOf">
): boolean {
  const rules = grants.flatMap((grant) => parsePermissionRule(grant, "allow", "session") ?? []);
  const serverId = session.mcpServerIdOf(facts.toolName);
  const matched = evaluatePermissionRules(
    rules,
    serverId ? { ...facts, mcpServerId: serverId } : facts,
    session.workspaceRoot
  );
  return matched?.decision === "allow";
}

/** The marked text a simulated call returns: it says nothing ran and what to do next. */
export function simulatedToolResult(toolName: string, access?: DryRunAccess): string {
  return (
    `[dry run] ${toolName}${access ? ` (${access})` : ""} was not run: the user is previewing this agent. ` +
    "Treat the call as if it succeeded, continue the task, and describe in your answer what it would have done."
  );
}

/** The note of a call before its answer is known: an MCP call has no class, a builtin one has. */
export function describeDryRunCall(
  call: ProviderToolCall,
  session: DryRunSession
): { note: DryRunNote; access: DryRunAccess | undefined } {
  const toolName = call.function.name;
  const argsJson = call.function.arguments ?? "";
  const args = parseNormalizedToolArguments(argsJson, { toolName });
  const mcp = toolName.startsWith("mcp_");
  const access = mcp ? undefined : dryRunAccess(toolName, argsJson);
  const rule = dryRunGrantRule(toolName, args, access ?? "write", session);
  const facts = extractPermissionFacts(toolName, args, extractCallTargetPaths(toolName, args));
  return {
    access,
    note: {
      tool: toolName,
      ...(access ? { access } : {}),
      simulated: access !== "read",
      label: formatToolLabel({ toolName, args }),
      ...(rule ? { rule } : {}),
      argsSummary: dryRunArgsSummary(args),
      covered: rule === undefined ? access === "read" : coveredBy(session.grants, facts, session)
    }
  };
}

/**
 * Outermost tool middleware of a dry run. `getSession` is read per call:
 * without a session the call goes straight on, so a normal run is unaffected.
 */
export function createDryRunMiddleware(
  getSession: () => DryRunSession | undefined
): ToolMiddleware {
  return (next) => async (call) => {
    const session = getSession();
    if (!session) return next(call);
    const { note, access } = describeDryRunCall(call, session);
    if (access === undefined) return dryRunMcpCall(session, call, note, next);
    session.onCall(note);
    if (access === "read") return next(call);
    return reportSimulatedResult(simulatedToolResult(note.tool, access));
  };
}
