/**
 * Argument-aware destructive-command rules for the shell safety plane.
 *
 * A regex over the raw line cannot tell `kubectl -n prod delete` from
 * `kubectl get ... delete`, nor `psql -c 'DROP TABLE t'` from
 * `grep 'DROP TABLE' migrations`. These rules read the tokenized segment:
 * the command word picks the rule, global flags are stepped over to reach the
 * verb, and SQL / Redis keywords only count where a client would execute them
 * — in its own arguments, in a pipeline feeding it, or in a here-document
 * handed to it. Every hit is an ask, never a block.
 */

import type { StepProseKey } from "../../agent/presentation/display-catalog/step-prose-en.js";
import {
  expandShellCommandSegments,
  segmentCommandWord,
  splitShellCommandSegments,
  stripLeadingEnvAssignments,
  tokenizeSegment
} from "./shell-command-segments.js";
import {
  DOCKER_GLOBAL_VALUE_OPTIONS,
  HELM_GLOBAL_VALUE_OPTIONS,
  KUBECTL_GLOBAL_VALUE_OPTIONS,
  withoutGlobalOptions
} from "./shell-global-options.js";
import { isWriteRedirect, looseWords, parseShell, type ShellWord } from "./shell-parse.js";
import {
  executedShellStrings,
  isShellStringArgument,
  MAX_INLINE_CODE_DEPTH,
  FIND_EXEC_ACTIONS,
  runsFollowingOperands,
  skipAssignmentsAndWrappers
} from "./shell-string-carriers.js";

type Reason = StepProseKey;
type FlagSet = ReadonlySet<string>;

const flags = (...names: string[]): FlagSet => new Set(names);

const DOCKER_VALUE_FLAGS = DOCKER_GLOBAL_VALUE_OPTIONS;
const COMPOSE_VALUE_FLAGS = flags(
  "-f",
  "--file",
  "-p",
  "--project-name",
  "--project-directory",
  "--env-file",
  "--profile",
  "--ansi",
  "--parallel",
  "--progress",
  "-H",
  "--host",
  "--context"
);
const KUBECTL_VALUE_FLAGS = KUBECTL_GLOBAL_VALUE_OPTIONS;
const HELM_VALUE_FLAGS = HELM_GLOBAL_VALUE_OPTIONS;

/** Operands of `args` (flags and the values of known value-flags stepped over), with their positions. */
function operands(args: readonly string[], valueFlags: FlagSet, from = 0): Array<[string, number]> {
  const found: Array<[string, number]> = [];
  for (let i = from; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--") {
      args.slice(i + 1).forEach((rest, k) => found.push([rest, i + 1 + k]));
      break;
    }
    if (arg.startsWith("-") && arg !== "-") {
      if (!arg.includes("=") && valueFlags.has(arg)) i += 1;
      continue;
    }
    found.push([arg, i]);
  }
  return found;
}

const isVolumesFlag = (arg: string): boolean => /^(?:-v|--volumes(?:=true)?)$/.test(arg);

function composeReason(args: readonly string[], from: number): Reason | null {
  const [verb] = operands(args, COMPOSE_VALUE_FLAGS, from);
  const rest = verb ? args.slice(verb[1] + 1) : [];
  if (verb?.[0] === "rm" && rest.some(isRecursiveOrForceFlag)) {
    return "ask.safety_reason.rm_recursive_or_forced";
  }
  if (verb?.[0] !== "down") return null;
  return rest.some(isVolumesFlag) ? "ask.safety_reason.docker_compose_down_volumes" : null;
}

const DOCKER_PRUNABLE = new Set(["system", "container", "image", "network", "builder", "buildx"]);

/** `docker <group> <verb>` object groups: `container rm` is `rm` for containers. */
const DOCKER_OBJECT_GROUPS = new Set([
  "buildx",
  "container",
  "image",
  "network",
  "volume",
  "service",
  "secret",
  "config",
  "plugin",
  "context",
  "node",
  "stack"
]);

/** A flag the generic delete pattern read as recursive or forced: a short cluster with `r` or `f`, or the long forms. */
const isRecursiveOrForceFlag = (arg: string): boolean =>
  /^(?:-[a-zA-Z]*[rf][a-zA-Z]*|--force(?:=true)?|--recursive)$/.test(arg);

/** The verb a docker / podman argv runs, with its object group (`container rm` → group `container`) and its index in `args`. */
function dockerVerb(
  args: readonly string[]
): { group?: string; verb: string; at: number; rest: string[] } | null {
  const [first, second] = operands(args, DOCKER_VALUE_FLAGS, 0);
  if (!first) return null;
  if (second && DOCKER_OBJECT_GROUPS.has(first[0])) {
    return { group: first[0], verb: second[0], at: second[1], rest: args.slice(second[1] + 1) };
  }
  return { verb: first[0], at: first[1], rest: args.slice(first[1] + 1) };
}

function dockerReason(args: readonly string[]): Reason | null {
  const [verb, sub] = operands(args, DOCKER_VALUE_FLAGS, 0);
  if (!verb) return null;
  if (verb[0] === "compose") return composeReason(args, verb[1] + 1);
  if (verb[0] === "volume" && sub && ["rm", "remove", "prune"].includes(sub[0])) {
    return "ask.safety_reason.docker_volume_rm";
  }
  if (DOCKER_PRUNABLE.has(verb[0]) && sub?.[0] === "prune")
    return "ask.safety_reason.docker_system_prune";
  const run = dockerVerb(args);
  if (!run) return null;
  const ofContainers = run.group === undefined || run.group === "container";
  if (ofContainers && run.verb === "kill") return "ask.safety_reason.docker_container_remove";
  if (run.verb === "rm" && run.rest.some(isRecursiveOrForceFlag)) {
    return ofContainers
      ? "ask.safety_reason.docker_container_remove"
      : "ask.safety_reason.rm_recursive_or_forced";
  }
  return null;
}

function kubectlReason(args: readonly string[]): Reason | null {
  return operands(args, KUBECTL_VALUE_FLAGS)[0]?.[0] === "delete"
    ? "ask.safety_reason.kubectl_delete"
    : null;
}

function helmReason(args: readonly string[]): Reason | null {
  const verb = operands(args, HELM_VALUE_FLAGS)[0]?.[0];
  return verb === "uninstall" || verb === "delete" ? "ask.safety_reason.helm_uninstall" : null;
}

const FORCE_CLUSTER = /^-[a-zA-Z]*f[a-zA-Z]*$/;
const SHORT_CLUSTER = /^-[a-zA-Z]+$/;
const DRY_RUN_CLUSTER = /^-[a-zA-Z]*n[a-zA-Z]*$/;

/** Operands (non-option words) of a git subcommand's arguments. */
const gitOperands = (args: readonly string[]): string[] =>
  args.filter((arg) => arg === "." || !arg.startsWith("-"));

function gitPushReason(args: readonly string[]): Reason | null {
  const rewritesRemote = args.some(
    (arg) =>
      arg === "--force" ||
      arg === "--delete" ||
      arg === "--mirror" ||
      arg === "-d" ||
      (SHORT_CLUSTER.test(arg) && FORCE_CLUSTER.test(arg))
  );
  const refspecs = gitOperands(args).slice(1);
  const rewritesRef = refspecs.some((arg) => arg.startsWith("+") || arg.startsWith(":"));
  return rewritesRemote || rewritesRef ? "ask.safety_reason.force_push" : null;
}

/** `git <subcommand> …` with its global options (`-C dir`, `-c k=v`, …) stepped over. */
function gitReason(args: readonly string[]): Reason | null {
  const [verb, ...rest] = withoutGlobalOptions(["git", ...args]).slice(1);
  switch (verb) {
    case "reset":
      return rest.includes("--hard") ? "ask.safety_reason.discards_uncommitted" : null;
    case "clean": {
      const dryRun = rest.some((arg) => arg === "--dry-run" || DRY_RUN_CLUSTER.test(arg));
      return !dryRun && rest.some((arg) => arg === "--force" || FORCE_CLUSTER.test(arg))
        ? "ask.safety_reason.deletes_untracked"
        : null;
    }
    case "push":
      return gitPushReason(rest);
    case "checkout":
      return rest.includes(".") || rest.includes("--force") || rest.some((a) => /^-[a-z]*f/.test(a))
        ? "ask.safety_reason.discards_uncommitted"
        : null;
    case "restore": {
      const indexOnly =
        rest.some((arg) => arg === "--staged" || arg === "-S") &&
        !rest.some((arg) => arg === "--worktree" || arg === "-W");
      return rest.includes(".") && !indexOnly ? "ask.safety_reason.discards_uncommitted" : null;
    }
    case "rm":
      return rmReason(rest);
    case "filter-branch":
      return "ask.safety_reason.force_push";
    default:
      return null;
  }
}

/** `find` actions that remove what they match: `-delete`, and `-exec rm …`. */
function findReason(args: readonly string[]): Reason | null {
  if (args.includes("-delete")) return "ask.safety_reason.find_delete";
  for (let i = 0; i < args.length; i += 1) {
    if (!FIND_EXEC_ACTIONS.has(args[i]!)) continue;
    const program = args[i + 1];
    const base = program === undefined ? "" : (program.split("/").pop() ?? program).toLowerCase();
    if (FIND_REMOVING_PROGRAMS.has(base)) return "ask.safety_reason.find_delete";
  }
  return null;
}

const FIND_REMOVING_PROGRAMS = new Set(["rm", "shred", "unlink", "rmdir"]);

/** Flags of `rm`-like programs: recursive and forced deletion in any spelling (`-rf`, `-r -f`, `-R`, `--recursive`). */
function removalFlags(args: readonly string[]): { recursive: boolean; force: boolean } {
  let recursive = false;
  let force = false;
  for (const arg of args) {
    if (arg === "--") break;
    if (arg.startsWith("--")) {
      const name = arg.split("=")[0];
      recursive ||= name === "--recursive";
      force ||= name === "--force";
    } else if (/^-[a-zA-Z]/.test(arg)) {
      recursive ||= /^-[a-zA-Z]*[rR]/.test(arg);
      force ||= /^-[a-zA-Z]*[fF]/.test(arg);
    }
  }
  return { recursive, force };
}

const hasNoPreserveRoot = (args: readonly string[]): boolean => args.includes("--no-preserve-root");

function rmReason(args: readonly string[]): Reason | null {
  const { recursive, force } = removalFlags(args);
  if (recursive && force) return "ask.safety_reason.rm_recursive_forced";
  if (recursive || force) return "ask.safety_reason.rm_recursive_or_forced";
  return hasNoPreserveRoot(args) ? "ask.safety_reason.no_preserve_root" : null;
}

/** `chmod` / `chown` over a whole tree. */
function recursiveOwnershipReason(args: readonly string[]): Reason | null {
  if (hasNoPreserveRoot(args)) return "ask.safety_reason.no_preserve_root";
  return args.some((arg) => arg === "--recursive" || /^-[a-zA-Z]*R/.test(arg))
    ? "ask.safety_reason.recursive_permission_change"
    : null;
}

/** `truncate` to size zero: `-s 0`, `-s0`, `--size=0`, `--size 0`. */
function truncateReason(args: readonly string[]): Reason | null {
  const toZero = args.some(
    (arg, i) =>
      ((arg === "-s" || arg === "--size") && args[i + 1] === "0") ||
      arg === "-s0" ||
      arg === "--size=0"
  );
  return toZero ? "ask.safety_reason.file_truncation" : null;
}

/** Command word -> rule over the arguments after it. */
const ARGV_RULES: Readonly<Record<string, (args: readonly string[]) => Reason | null>> = {
  docker: dockerReason,
  podman: dockerReason,
  "docker-compose": (args) => composeReason(args, 0),
  git: gitReason,
  find: findReason,
  kubectl: kubectlReason,
  helm: helmReason,
  dropdb: () => "ask.safety_reason.sql_drop_database",
  mysqladmin: (args) => (args.includes("drop") ? "ask.safety_reason.sql_drop_database" : null),
  rm: rmReason,
  dd: (args) =>
    args.some((arg) => arg.startsWith("of=")) ? "ask.safety_reason.raw_disk_write" : null,
  shred: () => "ask.safety_reason.unrecoverable_overwrite",
  truncate: truncateReason,
  chmod: recursiveOwnershipReason,
  chown: recursiveOwnershipReason
};

function argvRule(word: string): ((args: readonly string[]) => Reason | null) | undefined {
  if (Object.hasOwn(ARGV_RULES, word)) return ARGV_RULES[word];
  return /^mkfs(\.\w+)?$/.test(word) ? () => "ask.safety_reason.filesystem_format" : undefined;
}

const basenameLower = (token: string): string => (token.split("/").pop() ?? token).toLowerCase();

/** The words that form a segment's command line: assignments, program and arguments; redirects, operators and a leading `!` are not part of it. */
export function commandLineWords(segment: string): ShellWord[] {
  const parse = parseShell(segment);
  const words = parse.ok
    ? parse.words.filter(
        (word) => word.role === "assign" || word.role === "name" || word.role === "arg"
      )
    : looseWords(segment);
  return words[0]?.text === "!" ? words.slice(1) : words;
}

export interface CommandLine {
  /** The program, lowercased basename, behind assignments and pass-through wrappers. */
  word: string;
  args: string[];
  argWords: ShellWord[];
}

/** The program a command line runs and its arguments, or null when it names none. */
export function commandOf(words: readonly ShellWord[]): CommandLine | null {
  const at = skipAssignmentsAndWrappers(
    words.map((word) => word.text),
    0
  );
  const head = words[at];
  if (!head) return null;
  const argWords = words.slice(at + 1);
  return {
    word: basenameLower(head.text),
    args: argWords.map((word) => word.text),
    argWords
  };
}

/** The words of a segment with each string a shell-running form executes spelled out; other quoted text stays one word. */
function flattenedWords(segment: string, depth = 0): string[] {
  const words = tokenizeSegment(stripLeadingEnvAssignments(segment));
  if (depth > MAX_INLINE_CODE_DEPTH) return words;
  return words.flatMap((word, i) =>
    isShellStringArgument(words, i) ? flattenedWords(word, depth + 1) : [word]
  );
}

/**
 * `git` / `find` run behind a wrapper the generic command word skips past
 * (`timeout 5 git push -f`) or inside a quoted nested command (`ssh host "git
 * push -f"`, `sh -c '…'`, `su -c '…'`). A `git` or `find` word at any position
 * is judged as the command: `echo git push -f` asks too, and a needless ask
 * is the safe side.
 */
function wrappedArgvReason(segment: string): Reason | null {
  const words = flattenedWords(segment);
  for (let i = 0; i < words.length; i += 1) {
    const name = (words[i]!.split("/").pop() ?? words[i]!).toLowerCase();
    if (name !== "git" && name !== "find") continue;
    const reason = ARGV_RULES[name]!(words.slice(i + 1));
    if (reason) return reason;
  }
  return null;
}

const RAW_DEVICE = /^\/dev\/(?:sd|nvme|disk)/i;

/** A redirect that writes into a raw disk device. */
function rawDeviceRedirectReason(segment: string): Reason | null {
  const parse = parseShell(segment);
  const written = parse.ok
    ? parse.redirects.filter((r) => isWriteRedirect(r.operator)).map((r) => r.target ?? "")
    : looseWords(segment).flatMap((word, i, all) =>
        /^\d*>>?$/.test(all[i - 1]?.text ?? "") ? [word.text] : [word.text.replace(/^\d*>>?/, "")]
      );
  return written.some((target) => RAW_DEVICE.test(target))
    ? "ask.safety_reason.raw_device_write"
    : null;
}

/**
 * Text another program EXECUTES as shell is code: the string behind `ssh HOST`
 * or `su -c` is judged like a command line of its own. Code in other languages
 * (`python -c`, `node -e`) is not read; the OS sandbox is the boundary there.
 */
function executedStringReason(words: readonly ShellWord[], depth: number): Reason | null {
  if (depth >= MAX_INLINE_CODE_DEPTH) return null;
  for (const text of executedShellStrings(words.map((word) => word.text))) {
    for (const inner of expandShellCommandSegments(text)) {
      const reason = segmentReason(inner, depth + 1);
      if (reason) return reason;
    }
  }
  return null;
}

/**
 * `docker run IMG rm -rf /`, `docker exec C …`, `kubectl exec P -- …`: what
 * follows a verb that runs a command is a command line, and the image or pod
 * operand before it is not known to the table. A destructive program named at
 * any word of it is judged with the words after it; a needless ask is the safe side.
 */
function dispatchedProgramReason({ word, args }: CommandLine): Reason | null {
  const at = args.findIndex((arg) => runsFollowingOperands(word, arg));
  if (at === -1) return null;
  const rest = args.slice(at + 1);
  for (const [i, arg] of rest.entries()) {
    const reason = argvRule(basenameLower(arg))?.(rest.slice(i + 1));
    if (reason) return reason;
  }
  return null;
}

function segmentReason(segment: string, depth: number): Reason | null {
  const words = commandLineWords(segment);
  const argv = commandOf(words);
  const rule = argv ? argvRule(argv.word) : undefined;
  return (
    wrappedArgvReason(segment) ??
    (argv && rule ? rule(argv.args) : null) ??
    (argv ? dispatchedProgramReason(argv) : null) ??
    rawDeviceRedirectReason(segment) ??
    clientArgumentReason(segment) ??
    executedStringReason(words, depth)
  );
}

/**
 * The destructive reason of one segment, decided from its parsed command: the
 * program (behind assignments and wrappers) picks the rule and its own flags
 * are read. A word that is another program's argument (a commit message, a
 * grep pattern, an echo string) is data.
 */
export function argvDestructiveReason(segment: string): Reason | null {
  return segmentReason(segment, 0);
}

interface StatementRule {
  re: RegExp;
  reason: Reason;
}

const SQL_STATEMENTS: readonly StatementRule[] = [
  { re: /\bDROP\s+TABLE\b/i, reason: "ask.safety_reason.sql_drop_table" },
  { re: /\bDROP\s+(?:DATABASE|SCHEMA)\b/i, reason: "ask.safety_reason.sql_drop_database" },
  { re: /\bTRUNCATE\s+(?:TABLE\s+)?[\w"`[]/i, reason: "ask.safety_reason.sql_truncate_table" }
];
const REDIS_STATEMENTS: readonly StatementRule[] = [
  { re: /\bFLUSH(?:ALL|DB)\b/i, reason: "ask.safety_reason.redis_flush" }
];

/** Clients that execute statements given as arguments, piped in or heredoc'd. */
const STATEMENT_CLIENTS: Readonly<Record<string, readonly StatementRule[]>> = {
  psql: SQL_STATEMENTS,
  pgcli: SQL_STATEMENTS,
  mysql: SQL_STATEMENTS,
  mycli: SQL_STATEMENTS,
  mariadb: SQL_STATEMENTS,
  sqlite3: SQL_STATEMENTS,
  litecli: SQL_STATEMENTS,
  sqlcmd: SQL_STATEMENTS,
  duckdb: SQL_STATEMENTS,
  usql: SQL_STATEMENTS,
  snowsql: SQL_STATEMENTS,
  "clickhouse-client": SQL_STATEMENTS,
  "redis-cli": REDIS_STATEMENTS,
  "valkey-cli": REDIS_STATEMENTS
};

function firstMatch(rules: readonly StatementRule[], text: string): Reason | null {
  return rules.find(({ re }) => re.test(text))?.reason ?? null;
}

/** Statements in the client's own arguments (`psql -c '…'`, `sqlite3 db '…'`, `redis-cli flushall`). */
function clientArgumentReason(segment: string): Reason | null {
  const word = segmentCommandWord(segment);
  const rules = Object.hasOwn(STATEMENT_CLIENTS, word) ? STATEMENT_CLIENTS[word] : undefined;
  return rules ? firstMatch(rules, tokenizeSegment(segment).join(" ")) : null;
}

/** Statements fed to a client by the rest of its pipeline (`echo '…' | psql`). */
export function pipedStatementReason(command: string): { reason: Reason; matched: string } | null {
  for (const step of splitShellCommandSegments(command, { splitPipes: false })) {
    const stages = splitShellCommandSegments(step);
    if (stages.length < 2) continue;
    for (const [index, stage] of stages.entries()) {
      const rules = STATEMENT_CLIENTS[segmentCommandWord(stage)];
      const feeders = stages.filter((_, other) => other < index).join("\n");
      const reason = rules ? firstMatch(rules, feeders) : null;
      if (reason) return { reason, matched: step };
    }
  }
  return null;
}

/** Statements in a here-document whose host command is, or pipes into, a client. */
export function heredocStatementReason(
  command: string
): { reason: Reason; matched: string } | null {
  for (const { body, hosts } of parseShell(command).heredocs) {
    const rules = hosts.map((host) => STATEMENT_CLIENTS[segmentCommandWord(host)]).find(Boolean);
    const reason = rules ? firstMatch(rules, body) : null;
    if (reason) return { reason, matched: hosts.join(" | ") };
  }
  return null;
}

/** Statements typed into a running task: its reader is unknown, so any client's keywords count. */
export function stdinStatementReason(input: string): Reason | null {
  return firstMatch(SQL_STATEMENTS, input) ?? firstMatch(REDIS_STATEMENTS, input);
}
