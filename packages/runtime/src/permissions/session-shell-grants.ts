/**
 * What the user allows for this chat as the answer to an ask that is neither
 * destructive nor a secret class. Three kinds travel the dialog's existing
 * `rememberRule` channel under one scheme, so the user's settings never see
 * them: the middleware that owns the chat keeps them in memory and they end
 * with the chat. The sites a browser ask opened are kept beside them.
 *
 * - a command: the exact command, or the reviewed operation it is, may leave
 *   the sandbox;
 * - a git grant: the `git` tool's `commit`;
 * - a widening: the sandbox stays on and opens by exactly what a denial of
 *   this chat named (a credential file read, a host through the proxy). It can
 *   never name more than a denial did, so a rule cannot widen on its own say.
 *   It travels under its own scheme because the host keeps it for the project
 *   (`project-sandbox-grants.ts`) and later chats there start with it.
 */

import { randomBytes } from "node:crypto";
import path from "node:path";

import { releaseProxyIdentity } from "../tools/shell-sandbox/registry-proxy.js";
import { shellSandboxSettingsAreClosed } from "../tools/shell-sandbox/sandbox-platform.js";
import type { SandboxWidening, SandboxWideningStore } from "../tools/shell-sandbox/types.js";
import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import { isShellCommandAllowed } from "../tools/shell-allowlist-policy.js";
import { segmentCommandWord, stripLeadingEnvAssignments } from "../tools/shell-command-segments.js";
import { parseShell } from "../tools/shell-parse.js";
import { suggestShellEscalationGrants } from "../tools/shell-allow-prefix-policy.js";
import { escalationOperationOf } from "../tools/shell-escalation-operations.js";
import { isBlanketSafeCommandBase } from "../tools/shell-read-only.js";
import { resolveGitCall } from "../tools/tool-selectors.js";
import { parseNormalizedToolArguments } from "../tools/tool-arg-normalize.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const SCHEME = "session-shell:";
const WIDENING_SCHEME = "project-sandbox:";

/**
 * Whether the chat's escalation grants cover `command`. A grant is the exact
 * command the user approved, the bare name of an inert tool
 * (`suggestShellEscalationGrants`), or a reviewed operation
 * (`escalationOperationOf`: `git fetch`, `docker compose up`).
 * The exact one covers only that command, word for word, so a flag or operand
 * added later (`--upload-pack=...`) asks again; an operation covers the
 * wordings its table lists; an inert base covers what follows it. The allowlist matcher
 * still refuses what no allowance may cover (a flagged command, a file
 * redirect, nested execution).
 */
export function escalationGrantCovers(
  command: string,
  granted: readonly string[],
  workspaceRoot: string,
  cwd?: string
): boolean {
  const asked = command.trim();
  const operation = escalationOperationOf(asked, workspaceRoot, cwd);
  // An operation grant covers this wording of it; the matcher's refusals still apply.
  if (operation !== undefined && granted.some((grant) => grant.trim() === operation)) {
    return isShellCommandAllowed(command, [asked], workspaceRoot);
  }
  const covering = granted.filter(
    (grant) => grant.trim() === asked || isBlanketSafeCommandBase(grant.trim().toLowerCase())
  );
  return covering.length > 0 && isShellCommandAllowed(command, covering, workspaceRoot);
}

export type SessionShellRule = { rule: string; label: string };

/**
 * Programs the label names before folding the rest into `+N`.
 * @provenance design
 */
const LABEL_MAX_PROGRAMS = 3;
const NON_PROGRAM_WORD = /^[-"'`$(./~\\]|[=;|&<>(){}*?]/;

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
 * The line from its first command that runs a program: a leading `cd <dir> &&`
 * and environment assignments name nothing the user is asked about.
 */
function labelledCommand(prefix: string): string {
  try {
    for (const unit of parseShell(prefix).units) {
      if (unit.kind !== "command") continue;
      const text = stripLeadingEnvAssignments(unit.text).trim();
      if (text && segmentCommandWord(text) !== "cd") return text;
    }
  } catch (error) {
    noteSuppressedError("session-shell-grants.labelledCommand", error, "probe");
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

export function sessionShellRule(prefixes: readonly string[]): SessionShellRule | undefined {
  if (prefixes.length === 0) return undefined;
  return { rule: `${SCHEME}${JSON.stringify(prefixes)}`, label: sessionShellLabel(prefixes) };
}

/** The prefixes a session rule carries; undefined for any other rule (a settings rule). */
export function parseSessionShellRule(rule: string): string[] | undefined {
  if (!rule.startsWith(SCHEME)) return undefined;
  try {
    const parsed: unknown = JSON.parse(rule.slice(SCHEME.length));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
  } catch (error) {
    noteSuppressedError("session-shell-grants.parse", error, "probe");
    return [];
  }
}

/** What a `git` call asks the chat to remember: only a commit. A push is outward-facing and always asks. */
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

/** The git grant a session rule carries; undefined for any other rule. */
export function parseSessionGitRule(rule: string): string | undefined {
  if (!rule.startsWith(SCHEME)) return undefined;
  try {
    const parsed: unknown = JSON.parse(rule.slice(SCHEME.length));
    const key = isRecord(parsed) ? parsed.git : undefined;
    return typeof key === "string" && key.length > 0 ? key : undefined;
  } catch (error) {
    noteSuppressedError("session-shell-grants.parseGit", error, "probe");
    return undefined;
  }
}

/** Entries of a widening rule or a denial list the store keeps. @provenance cap */
export const WIDENING_MAX_ENTRIES = 16;
/** Denied commands remembered, newest last. @provenance cap */
const DENIED_COMMANDS_MAX = 8;
/** Commands whose last denial epoch is remembered (facts or not). @provenance cap */
const DENIAL_EPOCHS_MAX = 64;

function nonEmptyStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
        .slice(0, WIDENING_MAX_ENTRIES)
    : [];
}

function isEmptyWidening(widening: SandboxWidening): boolean {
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

/**
 * The chat-scoped answer an escalation ask offers for a command that is neither
 * destructive nor a secret class (those are asked every time): the widening its
 * denials named (the sandbox stays on), else the operation the command is, else
 * the exact-command grant.
 */
export function sessionEscalationRule(
  command: string,
  pending?: SandboxWidening,
  workspaceRoot?: string,
  cwd?: string
): SessionShellRule | undefined {
  const widening = pending ? wideningRule(pending) : undefined;
  if (widening) return widening;
  const operation = escalationOperationOf(command, workspaceRoot, cwd);
  // The trailing mark tells the user the grant is for the operation, not this one wording.
  if (operation !== undefined) {
    return { rule: `${SCHEME}${JSON.stringify([operation])}`, label: `${operation} …` };
  }
  return sessionShellRule(suggestShellEscalationGrants(command));
}

/** The directory a shell call starts in: the chat's start folder, then the call's own `working_directory`. */
export function shellStartDirectory(
  workspaceRoot: string,
  startDirectory: string | undefined,
  args: Record<string, unknown>
): string {
  const own = typeof args.working_directory === "string" ? args.working_directory : ".";
  return path.resolve(startDirectory ?? workspaceRoot, own);
}

/** The call with its leave-sandbox flag dropped: the user chose a widening over leaving. */
export function withoutEscalate(call: ProviderToolCall): ProviderToolCall {
  const args = parseNormalizedToolArguments(call.function.arguments ?? "", {
    toolName: call.function.name
  });
  const { escalate: _escalate, ...rest } = args;
  return { ...call, function: { ...call.function, arguments: JSON.stringify(rest) } };
}

/**
 * An `escalate=true` shell call the sandbox may already contain: the same call
 * without `escalate`. undefined = leave the call as it is. Two cases:
 *
 * - a widened chat, once per command since the widening last grew, unless
 *   the sandbox denied it in that time: a run that failed there for any other
 *   reason must not turn every later escalate of it into another silent run;
 * - a foreground command whose programs the sandbox has not stopped in this
 *   chat, once per program. A model escalates from habit or because a memory
 *   told it to; asking then names nothing and leaves the sandbox for something
 *   that may not need it. The one run inside either succeeds, or its denial
 *   says what the next ask is about (a credential file, a host).
 */
export function downgradedEscalation(
  call: ProviderToolCall,
  grants: SessionShellGrants,
  host: { osSandboxActive: boolean } | undefined
): ProviderToolCall | undefined {
  if (host?.osSandboxActive !== true) return undefined;
  if (call.function.name !== "shell_exec" && call.function.name !== "shell_start") return undefined;
  const args = parseNormalizedToolArguments(call.function.arguments ?? "", {
    toolName: call.function.name
  });
  const command = typeof args.command === "string" ? args.command.trim() : "";
  if (args.escalate !== true || !command) return undefined;
  if (grants.widened() && grants.claimWidenedRun(command)) return withoutEscalate(call);
  return call.function.name === "shell_exec" && grants.claimSandboxFirst(command)
    ? withoutEscalate(call)
    : undefined;
}

/**
 * The chat's shell runs in the closed OS sandbox: active, its settings closed,
 * the user opened it to nothing, and it may write no folder beyond the workspace.
 */
export function chatShellSandboxClosed(
  grants: SessionShellGrants,
  host:
    | { osSandboxActive: boolean; shellReach?: { writeRoots?: readonly string[] | undefined } }
    | undefined
): boolean {
  return (
    host?.osSandboxActive === true &&
    shellSandboxSettingsAreClosed() &&
    !grants.widened() &&
    (host.shellReach?.writeRoots?.length ?? 0) === 0
  );
}

/**
 * What the data-flow check of a shell call is told: whether the chat's sandbox
 * is closed, whether it is active with its network closed (it may hold
 * widenings, which open files and the user's hosts, never the network), and
 * which local origins the chat's own servers listen on.
 */
export function chatShellSandboxFacts(
  grants: SessionShellGrants,
  host:
    | (NonNullable<Parameters<typeof chatShellSandboxClosed>[1]> & {
        devServerOrigins?: readonly string[];
      })
    | undefined
): {
  shellSandboxClosed: boolean;
  shellNetworkClosed: boolean;
  ownServerOrigins?: readonly string[];
} {
  return {
    ...(host?.devServerOrigins ? { ownServerOrigins: host.devServerOrigins } : {}),
    shellSandboxClosed: chatShellSandboxClosed(grants, host),
    shellNetworkClosed: host?.osSandboxActive === true && shellSandboxSettingsAreClosed()
  };
}

/**
 * The result with the line that tells the model its escalated command ran
 * inside the sandbox: under the chat's widening, so it stops escalating, or as
 * the one first run there, so it knows what a retry with `escalate` means.
 */
export function widenedRunNote(result: string, grants: SessionShellGrants): string {
  // A structured result (a command still running in the background) stays parseable.
  if (result.trimStart().startsWith("{")) return result;
  if (!grants.widened()) {
    return `${result}\nRan inside the sandbox first: it had not stopped this program in this chat. If this result shows a denial or is missing what only the host has (credentials, sign-ins, other folders, the network), send the command again with escalate=true; the user is asked then.`;
  }
  const label = wideningRule(grants.granted())?.label ?? "";
  return `${result}\nRan inside the sandbox with this project's grants (${label}); commands that need only these run without escalate=true. A denial for anything else (another folder, device, process list or host) is not covered by them: send the command again with escalate=true and the user is asked.`;
}

/** The widening as a dialog answer the host keeps for the project; undefined when it names nothing. */
export function wideningRule(widening: SandboxWidening): SessionShellRule | undefined {
  if (isEmptyWidening(widening)) return undefined;
  const label = [...widenedFileLabels(widening.credentialFiles), ...widening.hosts].join(", ");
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
    noteSuppressedError("session-shell-grants.parseWidening", error, "probe");
    return undefined;
  }
}

/**
 * The programs a command line runs: the command word of every command on it,
 * without the tools that only look, move or wait. A model that escalates
 * rarely repeats the denied line word for word (`python manage.py check`
 * becomes `cd … && python manage.py check && python manage.py test …`); what
 * stays the same is the program the sandbox stopped.
 */
function programsOf(command: string): Set<string> {
  const programs = new Set<string>();
  try {
    for (const unit of parseShell(command).units) {
      if (unit.kind !== "command") continue;
      const word = segmentCommandWord(unit.text);
      if (word && word !== "cd" && word !== "sleep" && !isBlanketSafeCommandBase(word)) {
        programs.add(word);
      }
    }
  } catch (error) {
    // The parser gives up on a line of thousands of chained commands: nothing is offered for it.
    noteSuppressedError("session-shell-grants.programsOf", error, "probe");
    programs.clear();
  }
  return programs;
}

export interface SessionShellGrants extends SandboxWideningStore {
  /** Keeps the rule's grant when it is a session rule; false for a settings rule. */
  remember(rule: string): boolean;
  /** Live list for `isShellCommandAllowed`; `cd` is always covered, like the persisted list. */
  prefixes(): string[];
  /** The git grants of this chat (`gitGrantKey` values). */
  gitGrants(): string[];
  /** Allow rules for the sites the browser may use for the rest of this chat. */
  readonly browserSites: Set<string>;
  /**
   * What the sandbox's denials of this command, or of another line that runs
   * one of its programs, named and the user has not allowed yet: the widening
   * the next escalate ask of the command may offer.
   */
  pending(command: string): SandboxWidening;
  /** The chat holds at least one sandbox widening. */
  widened(): boolean;
  /**
   * Whether this escalated command runs inside the widened sandbox instead:
   * true once per command since the widening last grew, and never when the
   * sandbox denied it in that time. A true answer uses the turn up.
   */
  claimWidenedRun(command: string): boolean;
  /**
   * Whether this escalated line gets its one run inside the sandbox first:
   * true when it runs a program, and the sandbox has neither stopped nor
   * already been given a first run of any of its programs in this chat.
   * A true answer uses the turn up.
   */
  claimSandboxFirst(command: string): boolean;
  /** The permission plane ran this escalated call inside the sandbox instead (its result says so). */
  noteSandboxRun(toolCallId: string): void;
  /**
   * Whether the call was one such run; the answer is given once. The model's
   * next send of the same call is then what the result asked for, not a repeat.
   */
  takeSandboxRun(toolCallId: string): boolean;
  /** What the chat has learned and been told, for the next scope of the same chat (`restore`). */
  snapshot(): SessionShellGrantsState;
  /** The chat ended: its identity at the registry proxy goes with it. */
  dispose(): void;
}

/**
 * The part of a chat's grants that outlives its scope: the user's prefix and
 * git answers, the denials its sandbox runs showed, and which programs had
 * their one sandbox-first run. The widening itself lives with the project.
 */
export interface SessionShellGrantsState {
  granted: string[];
  gitGranted: string[];
  browserSites?: string[];
  denied: Array<[string, SandboxWidening]>;
  deniedEpoch: Array<[string, number]>;
  triedFirst: string[];
  widenedRuns: Array<[string, number]>;
  epoch: number;
}

export interface SessionShellGrantsOptions {
  /** What the project already allows (`loadProjectSandboxGrants`): the chat starts widened by it. */
  projectWidening?: SandboxWidening;
  /** Told the chat's whole widening each time a yes grew it, to keep it for the project. */
  onWidened?: (widening: SandboxWidening) => void;
  /** The `snapshot()` of the chat's previous scope: the chat goes on where it left off. */
  restore?: SessionShellGrantsState;
}

/**
 * A sandboxed run of this command, or of another line with one of its programs,
 * was denied for something the widening does not cover: a path or device (no
 * facts) or a file or host the user has not allowed. Running it inside the
 * widened sandbox again cannot help; its escalate is the user's ask.
 */
function deniedBeyondWidening(
  command: string,
  deniedLines: Iterable<string>,
  denied: ReadonlyMap<string, SandboxWidening>,
  widening: { files: ReadonlySet<string>; hosts: ReadonlySet<string> }
): boolean {
  const programs = programsOf(command);
  const asked = command.trim();
  return [...deniedLines].some((line) => {
    if (line !== asked && ![...programsOf(line)].some((word) => programs.has(word))) return false;
    const facts = denied.get(line);
    if (!facts) return true;
    return (
      facts.credentialFiles.some((file) => !widening.files.has(file)) ||
      facts.hosts.some((host) => !widening.hosts.has(host))
    );
  });
}

/** The in-memory grants of one chat; methods are arrow properties so they stay usable detached. */
class SessionShellGrantsStore implements SessionShellGrants {
  private readonly grantedPrefixes: Set<string>;
  private readonly gitGranted: Set<string>;
  readonly browserSites: Set<string>;
  private readonly wideningFiles: Set<string>;
  private readonly wideningHosts: Set<string>;
  private readonly denied: Map<string, SandboxWidening>;
  private readonly deniedEpoch: Map<string, number>;
  /** Programs that had their one sandbox-first run in this chat. */
  private readonly triedFirst: Set<string>;
  /** Commands that had their run inside the widened sandbox, by the epoch it was for. */
  private readonly widenedRuns: Map<string, number>;
  private epoch: number;
  /** Calls the permission plane ran inside the sandbox instead, until the loop guard read them. */
  private readonly sandboxRuns = new Set<string>();
  private token: string | undefined;

  constructor(private readonly options: SessionShellGrantsOptions) {
    const saved = options.restore;
    this.grantedPrefixes = new Set<string>(saved?.granted);
    this.gitGranted = new Set<string>(saved?.gitGranted);
    this.browserSites = new Set<string>(saved?.browserSites);
    this.wideningFiles = new Set<string>(
      (options.projectWidening?.credentialFiles ?? []).slice(0, WIDENING_MAX_ENTRIES)
    );
    this.wideningHosts = new Set<string>(
      (options.projectWidening?.hosts ?? []).slice(0, WIDENING_MAX_ENTRIES)
    );
    this.denied = new Map<string, SandboxWidening>(saved?.denied);
    this.deniedEpoch = new Map<string, number>(saved?.deniedEpoch);
    this.triedFirst = new Set<string>(saved?.triedFirst);
    this.widenedRuns = new Map<string, number>(saved?.widenedRuns);
    this.epoch = saved?.epoch ?? 0;
  }

  private namedByDenial(kind: keyof SandboxWidening, entry: string): boolean {
    return [...this.denied.values()].some((facts) => facts[kind].includes(entry));
  }

  private static unionInto(target: Set<string>, entries: readonly string[]): void {
    for (const entry of entries.slice(0, WIDENING_MAX_ENTRIES)) target.add(entry);
  }

  private rememberWidening(widening: SandboxWidening): void {
    const before = this.wideningFiles.size + this.wideningHosts.size;
    // Only what a denial of this chat named; anything else in the rule is ignored.
    SessionShellGrantsStore.unionInto(
      this.wideningFiles,
      widening.credentialFiles.filter((file) => this.namedByDenial("credentialFiles", file))
    );
    SessionShellGrantsStore.unionInto(
      this.wideningHosts,
      widening.hosts.filter((host) => this.namedByDenial("hosts", host))
    );
    if (this.wideningFiles.size + this.wideningHosts.size > before) {
      this.epoch += 1;
      this.options.onWidened?.(this.granted());
    }
  }

  remember = (rule: string): boolean => {
    const widening = parseWideningRule(rule);
    if (widening) {
      this.rememberWidening(widening);
      return true;
    }
    const gitKey = parseSessionGitRule(rule);
    if (gitKey) {
      this.gitGranted.add(gitKey);
      return true;
    }
    const prefixes = parseSessionShellRule(rule);
    if (prefixes === undefined) return false;
    for (const prefix of prefixes) {
      this.grantedPrefixes.add(prefix);
      // The user already answered for these programs: a grant is used, not preceded by a sandbox run.
      for (const word of programsOf(prefix)) this.triedFirst.add(word);
    }
    return true;
  };

  gitGrants = (): string[] => [...this.gitGranted];
  prefixes = (): string[] => (this.grantedPrefixes.size > 0 ? ["cd", ...this.grantedPrefixes] : []);
  granted = (): SandboxWidening => ({
    credentialFiles: [...this.wideningFiles],
    hosts: [...this.wideningHosts]
  });

  noteDenied = (facts: SandboxWidening, command: string): void => {
    const key = command.trim();
    if (!key) return;
    this.deniedEpoch.delete(key);
    this.deniedEpoch.set(key, this.epoch);
    while (this.deniedEpoch.size > DENIAL_EPOCHS_MAX)
      this.deniedEpoch.delete(this.deniedEpoch.keys().next().value!);
    if (isEmptyWidening(facts)) return;
    const before = this.denied.get(key);
    this.denied.delete(key);
    this.denied.set(key, {
      credentialFiles: [...new Set([...(before?.credentialFiles ?? []), ...facts.credentialFiles])],
      hosts: [...new Set([...(before?.hosts ?? []), ...facts.hosts])]
    });
    while (this.denied.size > DENIED_COMMANDS_MAX)
      this.denied.delete(this.denied.keys().next().value!);
  };

  hostDenied = (host: string): boolean => this.namedByDenial("hosts", host);

  pending = (command: string): SandboxWidening => {
    const asked = command.trim();
    const programs = programsOf(asked);
    const named = [...this.denied].filter(
      ([line]) => line === asked || [...programsOf(line)].some((word) => programs.has(word))
    );
    const open = (kind: keyof SandboxWidening, allowed: Set<string>): string[] => [
      ...new Set(named.flatMap(([, facts]) => facts[kind]).filter((entry) => !allowed.has(entry)))
    ];
    return {
      credentialFiles: open("credentialFiles", this.wideningFiles),
      hosts: open("hosts", this.wideningHosts)
    };
  };

  widened = (): boolean => this.wideningFiles.size + this.wideningHosts.size > 0;

  claimWidenedRun = (command: string): boolean => {
    const key = command.trim();
    if (this.deniedEpoch.get(key) === this.epoch || this.widenedRuns.get(key) === this.epoch) {
      return false;
    }
    const widening = { files: this.wideningFiles, hosts: this.wideningHosts };
    if (deniedBeyondWidening(key, this.deniedEpoch.keys(), this.denied, widening)) return false;
    this.widenedRuns.delete(key);
    this.widenedRuns.set(key, this.epoch);
    while (this.widenedRuns.size > DENIAL_EPOCHS_MAX)
      this.widenedRuns.delete(this.widenedRuns.keys().next().value!);
    return true;
  };

  claimSandboxFirst = (command: string): boolean => {
    const programs = programsOf(command);
    if (programs.size === 0) return false;
    const known = (word: string): boolean =>
      this.triedFirst.has(word) ||
      [...this.deniedEpoch.keys()].some((line) => programsOf(line).has(word));
    if ([...programs].some(known)) return false;
    for (const word of programs) this.triedFirst.add(word);
    while (this.triedFirst.size > DENIAL_EPOCHS_MAX)
      this.triedFirst.delete(this.triedFirst.values().next().value!);
    return true;
  };

  snapshot = (): SessionShellGrantsState => ({
    granted: [...this.grantedPrefixes],
    gitGranted: [...this.gitGranted],
    browserSites: [...this.browserSites],
    denied: [...this.denied].map(([line, facts]) => [line, structuredClone(facts)]),
    deniedEpoch: [...this.deniedEpoch],
    triedFirst: [...this.triedFirst],
    widenedRuns: [...this.widenedRuns],
    epoch: this.epoch
  });

  noteSandboxRun = (toolCallId: string): void => {
    this.sandboxRuns.add(toolCallId);
    while (this.sandboxRuns.size > DENIAL_EPOCHS_MAX)
      this.sandboxRuns.delete(this.sandboxRuns.values().next().value!);
  };

  takeSandboxRun = (toolCallId: string): boolean => this.sandboxRuns.delete(toolCallId);
  hostToken = (): string => (this.token ??= randomBytes(16).toString("hex"));

  dispose = (): void => {
    if (this.token) releaseProxyIdentity(this.token);
    this.token = undefined;
  };
}

export function createSessionShellGrants(
  options: SessionShellGrantsOptions = {}
): SessionShellGrants {
  return new SessionShellGrantsStore(options);
}
