/**
 * The rule strings a chat-scoped answer travels as (`rememberRule` of the
 * dialog), and the labels shown for them: a command, a `git` commit, an MCP
 * tool, a host the user had refused, a widening of the sandbox. What each one allows is decided in
 * `session-shell-grants.ts`.
 */
import path from "node:path";

import type { SandboxWidening } from "../sandbox/types.js";
import {
  segmentCommandWord,
  stripLeadingEnvAssignments
} from "../sandbox/shell/shell-command-segments.js";
import { parseShell } from "../sandbox/shell/shell-parse.js";
import { resolveGitCall } from "../tools/tool-selectors.js";
import { isRecord } from "../utils/unknown-record.js";
import { hostLabel } from "../sandbox/network-policy.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const SCHEME = "session-shell:";
const WIDENING_SCHEME = "project-sandbox:";

export type SessionShellRule = { rule: string; label: string };

/**
 * Programs the label names before folding the rest into `+N`.
 * @provenance design
 */
const LABEL_MAX_PROGRAMS = 3;
const NON_PROGRAM_WORD = /^[-"'`$(./~\\]|[=;|&<>(){}*?]/;

/** Builtins that only set up the shell for the commands after them. */
const SETUP_WORDS: ReadonlySet<string | undefined> = new Set(["cd", "set"]);

/** The command words before the first flag, quoted, path-like or compound argument. */
function programWords(prefix: string): string {
  const words: string[] = [];
  for (const word of prefix.trim().split(/\s+/)) {
    if (word.length === 0 || (words.length > 0 && NON_PROGRAM_WORD.test(word))) break;
    words.push(word);
  }
  return words.join(" ") || prefix.trim();
}

/**
 * The line from its first command that runs a program: a leading `cd <dir> &&`,
 * `set -e` and environment assignments name nothing the user is asked about.
 */
function labelledCommand(prefix: string): string {
  try {
    for (const unit of parseShell(prefix).units) {
      if (unit.kind !== "command") continue;
      const text = stripLeadingEnvAssignments(unit.text).trim();
      if (text && !SETUP_WORDS.has(segmentCommandWord(text))) return text;
    }
  } catch (error) {
    noteSuppressedError("session-shell-rules.labelledCommand", error, "probe");
  }
  return prefix;
}

/** Compact display label: programs only, deduped, `+N` past three. */
export function sessionShellLabel(prefixes: readonly string[]): string {
  const programs = [...new Set(prefixes.map((prefix) => programWords(labelledCommand(prefix))))];
  const shown = programs.slice(0, LABEL_MAX_PROGRAMS).join(", ");
  return programs.length > LABEL_MAX_PROGRAMS
    ? `${shown} +${programs.length - LABEL_MAX_PROGRAMS}`
    : shown;
}

export function sessionShellRule(
  prefixes: readonly string[],
  label = sessionShellLabel(prefixes)
): SessionShellRule | undefined {
  if (prefixes.length === 0) return undefined;
  return { rule: `${SCHEME}${JSON.stringify(prefixes)}`, label };
}

/** The prefixes a session rule carries; undefined for any other rule (a settings rule). */
export function parseSessionShellRule(rule: string): string[] | undefined {
  if (!rule.startsWith(SCHEME)) return undefined;
  try {
    const parsed: unknown = JSON.parse(rule.slice(SCHEME.length));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
  } catch (error) {
    noteSuppressedError("session-shell-rules.parse", error, "probe");
    return [];
  }
}

/** What a `git` call asks the chat to remember: only a commit. A push asks unless its pull request says otherwise (`pushRule`). */
export function gitGrantKey(toolName: string, args: Record<string, unknown>): string | undefined {
  return resolveGitCall(toolName, args)?.domain === "commit" ? "commit" : undefined;
}

/** The chat-scoped answer a `git` commit ask offers; undefined for any other call. */
export function gitRememberRule(
  toolName: string,
  args: Record<string, unknown>
): SessionShellRule | undefined {
  const key = gitGrantKey(toolName, args);
  return key ? sessionGitRule(key) : undefined;
}

/** A `git` commit the user already allowed for this chat. */
export function gitGrantCovers(
  granted: readonly string[] | undefined,
  toolName: string,
  args: Record<string, unknown>
): boolean {
  if (!granted || granted.length === 0) return false;
  const key = gitGrantKey(toolName, args);
  return key !== undefined && granted.includes(key);
}

export function sessionGitRule(key: string): SessionShellRule {
  return { rule: `${SCHEME}${JSON.stringify({ git: key })}`, label: `git ${key}` };
}

const PUSH_KEY = "push ";

/** The answer that lets a chat push to the branch of the pull request it looks after. */
export function pushRule(branch: string, pullRequest: number): SessionShellRule {
  return { rule: sessionGitRule(`${PUSH_KEY}${branch}`).rule, label: `git push (#${pullRequest})` };
}

/** Whether the rule is that answer. */
export function isPushRule(rule: string): boolean {
  return parseSessionGitRule(rule)?.startsWith(PUSH_KEY) === true;
}

/** The git grant a session rule carries; undefined for any other rule. */
export function parseSessionGitRule(rule: string): string | undefined {
  if (!rule.startsWith(SCHEME)) return undefined;
  try {
    const parsed: unknown = JSON.parse(rule.slice(SCHEME.length));
    const key = isRecord(parsed) ? parsed.git : undefined;
    return typeof key === "string" && key.length > 0 ? key : undefined;
  } catch (error) {
    noteSuppressedError("session-shell-rules.parseGit", error, "probe");
    return undefined;
  }
}

/** The chat-scoped answer for one bridged MCP tool; `label` is its display name. */
export function sessionMcpRule(toolName: string, label: string): SessionShellRule {
  return { rule: `${SCHEME}${JSON.stringify({ mcp: toolName })}`, label };
}

/** The MCP tool a session rule carries; undefined for any other rule. */
export function parseSessionMcpRule(rule: string): string | undefined {
  if (!rule.startsWith(SCHEME)) return undefined;
  try {
    const parsed: unknown = JSON.parse(rule.slice(SCHEME.length));
    const tool = isRecord(parsed) ? parsed.mcp : undefined;
    return typeof tool === "string" && tool.startsWith("mcp_") ? tool : undefined;
  } catch (error) {
    noteSuppressedError("session-shell-rules.parseMcp", error, "probe");
    return undefined;
  }
}

/** Entries of a widening rule or a denial list the store keeps. @provenance cap */
export const WIDENING_MAX_ENTRIES = 16;

/** The chat-scoped answer that lets the web tools read hosts the user had refused. */
export function sessionWebRule(hosts: readonly string[]): SessionShellRule {
  return { rule: `${SCHEME}${JSON.stringify({ web: hosts })}`, label: hosts.join(", ") };
}

/** The hosts a session rule lets the web tools read again; undefined for any other rule. */
export function parseSessionWebRule(rule: string): string[] | undefined {
  if (!rule.startsWith(SCHEME)) return undefined;
  try {
    const parsed: unknown = JSON.parse(rule.slice(SCHEME.length));
    const hosts = isRecord(parsed) ? nonEmptyStrings(parsed.web) : [];
    return hosts.length > 0 ? hosts : undefined;
  } catch (error) {
    noteSuppressedError("session-shell-rules.parseWeb", error, "probe");
    return undefined;
  }
}
function nonEmptyStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
        .slice(0, WIDENING_MAX_ENTRIES)
    : [];
}

export function isEmptyWidening(widening: SandboxWidening): boolean {
  return widening.credentialFiles.length === 0 && widening.hosts.length === 0;
}

/** Files by base name; the parent folder joins when two share one. */
function widenedFileLabels(files: readonly string[]): string[] {
  const bases = files.map((file) => path.basename(file));
  return files.map((file, index) =>
    bases.filter((base) => base === bases[index]).length > 1
      ? path.join(path.basename(path.dirname(file)), bases[index] ?? "")
      : (bases[index] ?? file)
  );
}

/** The widening as a dialog answer the host keeps for the project; undefined when it names nothing. */
export function wideningRule(widening: SandboxWidening): SessionShellRule | undefined {
  if (isEmptyWidening(widening)) return undefined;
  const label = [
    ...widenedFileLabels(widening.credentialFiles),
    ...widening.hosts.map(hostLabel)
  ].join(", ");
  return { rule: `${WIDENING_SCHEME}${JSON.stringify({ widen: widening })}`, label };
}

/** The widening a widening rule carries; undefined for any other rule. */
export function parseWideningRule(rule: string): SandboxWidening | undefined {
  if (!rule.startsWith(WIDENING_SCHEME)) return undefined;
  try {
    const parsed: unknown = JSON.parse(rule.slice(WIDENING_SCHEME.length));
    const widen = isRecord(parsed) && isRecord(parsed.widen) ? parsed.widen : undefined;
    if (!widen) return undefined;
    return {
      credentialFiles: nonEmptyStrings(widen.credentialFiles),
      hosts: nonEmptyStrings(widen.hosts)
    };
  } catch (error) {
    noteSuppressedError("session-shell-rules.parseWidening", error, "probe");
    return undefined;
  }
}
