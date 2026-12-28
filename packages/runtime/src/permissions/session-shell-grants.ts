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
import { releaseProxyIdentity } from "../sandbox/registry-proxy-grants.js";
import type { SandboxWidening, SandboxWideningStore } from "../sandbox/types.js";
import { segmentCommandWord } from "../sandbox/shell/shell-command-segments.js";
import { parseShell } from "../sandbox/shell/shell-parse.js";
import { isBlanketSafeCommandBase } from "../tools/shell/shell-read-only.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  isEmptyWidening,
  parseSessionGitRule,
  parseSessionMcpRule,
  parseSessionShellRule,
  parseWideningRule,
  WIDENING_MAX_ENTRIES
} from "./session-shell-rules.js";

/** Denied commands remembered, newest last. @provenance cap */
const DENIED_COMMANDS_MAX = 8;
/** Commands whose last denial epoch is remembered (facts or not). @provenance cap */
const DENIAL_EPOCHS_MAX = 64;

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
  /** The bridged MCP tools this chat allowed (`sessionMcpRule`). */
  mcpGrants(): string[];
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
  /** The user took these back: the chat's next sandboxed run no longer reaches them. */
  withdraw(widening: SandboxWidening): void;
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
  mcpGranted?: string[];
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
  private readonly mcpGranted: Set<string>;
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
    this.mcpGranted = new Set<string>(saved?.mcpGranted);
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
    const mcpTool = parseSessionMcpRule(rule);
    if (mcpTool) {
      this.mcpGranted.add(mcpTool);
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

  withdraw = (widening: SandboxWidening): void => {
    for (const file of widening.credentialFiles) this.wideningFiles.delete(file);
    for (const host of widening.hosts) this.wideningHosts.delete(host);
    this.epoch += 1;
  };

  gitGrants = (): string[] => [...this.gitGranted];
  mcpGrants = (): string[] => [...this.mcpGranted];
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
    mcpGranted: [...this.mcpGranted],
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
