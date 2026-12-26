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

import type { StepProseKey } from "../../display-catalog/step-prose-en.js";
import {
  expandShellCommandSegments,
  stripLeadingEnvAssignments,
  tokenizeSegment
} from "./shell-command-segments.js";
import { withoutGlobalOptions } from "./shell-global-options.js";
import { isWriteRedirect, looseWords, parseShell, type ShellWord } from "./shell-parse.js";
import {
  executedShellStrings,
  isShellStringArgument,
  MAX_INLINE_CODE_DEPTH,
  FIND_EXEC_ACTIONS,
  runsFollowingOperands,
  skipAssignmentsAndWrappers
} from "./shell-string-carriers.js";
import {
  dockerReason,
  composeReason,
  kubectlReason,
  helmReason
} from "./shell-safety-containers.js";
import { clientArgumentReason } from "./shell-safety-statements.js";

export type Reason = StepProseKey;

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
