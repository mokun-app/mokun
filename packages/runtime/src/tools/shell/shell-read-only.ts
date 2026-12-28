/**
 * "Provably read-only" shell commands — the one predicate behind the ghost
 * snapshot skip (checkpoints), the scheme-less host scan at network sinks and
 * the high-risk-action guard's operand exemption. A wrong "read-only" verdict is
 * a missed checkpoint or a missed egress host, so the predicate allows only what
 * it can name: an inspect-only command word that resolves to the system tool,
 * spelled with options that neither run another program nor write a file.
 */

import {
  isCommandWrapperWord,
  splitShellCommandSegments,
  commandContainsNestedShellExecution
} from "../../sandbox/shell/shell-command-segments.js";
import { shellWords, type ShellWord } from "../../sandbox/shell/shell-words.js";
import {
  expandsToUnknownText,
  GIT_GREP_HAZARDS,
  GIT_HAZARDS,
  hasHazardousOption,
  TOOL_HAZARDS
} from "./shell-option-hazards.js";

/** Commands that only inspect — never write a workspace file (given no output redirect). */
const INSPECT_ONLY_COMMANDS = new Set([
  "cd",
  "ls",
  "pwd",
  "cat",
  "head",
  "tail",
  "wc",
  "grep",
  "egrep",
  "fgrep",
  "rg",
  "ag",
  "echo",
  "printf",
  "which",
  "whereis",
  "type",
  "whoami",
  "id",
  "date",
  "stat",
  "file",
  "tree",
  "du",
  "df",
  "cut",
  "tr",
  "nl",
  "basename",
  "dirname",
  "realpath",
  "readlink",
  "jq",
  "diff",
  "cmp",
  "comm",
  "printenv",
  "uname",
  "true",
  "false",
  "test",
  "[",
  "md5",
  "md5sum",
  "shasum",
  "sha1sum",
  "sha256sum",
  "column",
  "hostname",
  "uptime",
  "ps",
  "lsof",
  "find",
  "sort"
]);
/** Read-only git subcommands (refs / object reads; never the working tree). */
const INSPECT_ONLY_GIT = new Set([
  "status",
  "log",
  "diff",
  "show",
  "rev-parse",
  "ls-files",
  "grep",
  "blame",
  "describe",
  "shortlog",
  "cat-file",
  "ls-tree",
  "merge-base",
  "rev-list",
  "name-rev",
  "whatchanged"
]);

/** Inspect-only words whose arguments can still set system state (`date -s`, `hostname name`). */
const STATE_SETTING_COMMANDS = new Set(["date", "hostname"]);

/**
 * True for a command word that stays inert whatever follows it: inspect-only,
 * with no option that runs a program or writes a file. The one closed list an
 * "always allow all `<base>` commands" grant may be built from.
 */
export function isBlanketSafeCommandBase(name: string): boolean {
  return (
    INSPECT_ONLY_COMMANDS.has(name) &&
    name !== "find" &&
    !STATE_SETTING_COMMANDS.has(name) &&
    TOOL_HAZARDS[name] === undefined
  );
}

/** Directories whose binaries are the system tools; any other path is a script of the project or of /tmp. */
const SYSTEM_BIN_DIRS = new Set(["/bin", "/usr/bin", "/usr/local/bin", "/opt/homebrew/bin"]);
/** Prefixes that do not hand the rest of the line to the system tool: script interpreters and privilege changes. */
const OPAQUE_PREFIXES = new Set(["bash", "sh", "zsh", "osascript", "sudo"]);
export const ENV_ASSIGNMENT_RE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
const ANY_VALUE_RE = /^/;
/**
 * Leading assignments that only shape output, as `[name, allowed value]`; any
 * other (`PATH`, `GIT_*`, `LD_*`, `LESSOPEN`, `BASH_ENV`, …) can change which
 * program runs. A pager is harmless only when it is `cat` or empty, `LESS` only
 * as option letters.
 */
const HARMLESS_ENV: ReadonlyArray<readonly [name: RegExp, value: RegExp]> = [
  [/^(?:LC_[A-Z_]+|LANG|LANGUAGE|TZ|TERM|COLUMNS|LINES|NO_COLOR|CI|NODE_ENV)$/, ANY_VALUE_RE],
  [/^(?:CLICOLOR|CLICOLOR_FORCE|FORCE_COLOR)$/, ANY_VALUE_RE],
  [/^(?:GIT_)?PAGER$/, /^(?:cat)?$/],
  [/^LESS$/, /^[-A-Za-z0-9 ]*$/],
  [/^(?:GIT_TERMINAL_PROMPT|GIT_OPTIONAL_LOCKS)$/, /^0$/]
];

function isHarmlessEnvAssignment(word: string): boolean {
  const match = ENV_ASSIGNMENT_RE.exec(word);
  return Boolean(
    match && HARMLESS_ENV.some(([name, value]) => name.test(match[1]!) && value.test(match[2]!))
  );
}

/** `find` primaries that run a program or write; exact, `find` has no abbreviations. */
const FIND_WRITE_PRIMARIES = new Set([
  "-delete",
  "-exec",
  "-execdir",
  "-ok",
  "-okdir",
  "-fprint",
  "-fprint0",
  "-fprintf",
  "-fls"
]);
/** Git options before the subcommand that take no value and run nothing. */
const GIT_HARMLESS_GLOBALS = new Set([
  "--no-pager",
  "-P",
  "--no-optional-locks",
  "--no-replace-objects",
  "--literal-pathspecs"
]);
const GIT_VALUE_GLOBALS = new Set(["-C", "--git-dir", "--work-tree"]);
const GIT_INLINE_VALUE_GLOBAL_RE = /^--(?:git-dir|work-tree)=/;

/** Output redirection to anything but /dev/null or another descriptor. */
export function redirectsToFile(segment: string): boolean {
  // An unterminated quote is consumed once and kept, so a `>` behind it still counts.
  const unquoted = segment.replace(
    /'[^']*'|"(?:\\.|[^"\\])*("?)/g,
    (span: string, close: string | undefined) => (close === "" ? span : "''")
  );
  const stripped = unquoted
    .replace(/[0-9&]?>>?\s*\/dev\/null\b/g, "")
    .replace(/[0-9]?>&(?:[0-9]+|-)(?![^\s;&|])/g, "");
  return stripped.includes(">");
}

export interface ShellInvocation {
  name: string;
  args: string[];
  /** The same arguments with what the shell would still rewrite in them. */
  argWords: ShellWord[];
  argsExpand: boolean;
}

/** The program a segment runs and its arguments; null when it cannot be named with certainty. */
export function parseShellInvocation(segment: string): ShellInvocation | null {
  const words: ShellWord[] = shellWords(segment);
  let i = 0;
  for (; i < words.length; i += 1) {
    const text = words[i]!.text;
    if (ENV_ASSIGNMENT_RE.test(text)) {
      if (!isHarmlessEnvAssignment(text)) return null;
      continue;
    }
    if (OPAQUE_PREFIXES.has(text)) return null;
    if (!isCommandWrapperWord(text)) break;
  }
  const command = words[i];
  if (!command || command.expands) return null;
  const slashAt = command.text.lastIndexOf("/");
  if (slashAt >= 0 && !SYSTEM_BIN_DIRS.has(command.text.slice(0, slashAt))) return null;
  const argWords = words.slice(i + 1);
  return {
    name: command.text.slice(slashAt + 1).toLowerCase(),
    args: argWords.map((word) => word.text),
    argWords,
    argsExpand: argWords.some(expandsToUnknownText)
  };
}

function gitIsInspectOnly(args: readonly string[]): boolean {
  let i = 0;
  for (; i < args.length; i += 1) {
    const arg = args[i]!;
    if (GIT_HARMLESS_GLOBALS.has(arg) || GIT_INLINE_VALUE_GLOBAL_RE.test(arg)) continue;
    if (GIT_VALUE_GLOBALS.has(arg) && i + 1 < args.length) {
      i += 1;
      continue;
    }
    break;
  }
  const sub = args[i];
  if (!sub || !INSPECT_ONLY_GIT.has(sub)) return false;
  return !hasHazardousOption(args.slice(i + 1), sub === "grep" ? GIT_GREP_HAZARDS : GIT_HAZARDS);
}

/** One segment runs only a system inspect-only tool, with no option that runs a program or writes a file. */
export function segmentIsInspectOnly(segment: string): boolean {
  if (redirectsToFile(segment)) return false;
  const call = parseShellInvocation(segment);
  if (!call) return false;
  const hazards = TOOL_HAZARDS[call.name];
  const hasOptionHazards = call.name === "git" || call.name === "find" || hazards !== undefined;
  if (hasOptionHazards && call.argsExpand) return false;
  if (call.name === "git") return gitIsInspectOnly(call.args);
  if (!INSPECT_ONLY_COMMANDS.has(call.name)) return false;
  if (call.name === "find") return !call.args.some((arg) => FIND_WRITE_PRIMARIES.has(arg));
  return !hasHazardousOption(call.args, hazards);
}

/**
 * True only when EVERY segment of the command provably leaves workspace files
 * alone and runs nothing but the system's inspect-only tools (no file redirect,
 * no substitution). Anything unsure counts as a mutation.
 */
export function isProvablyReadOnlyShellCommand(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed || /(?:<<|<<<)/.test(trimmed)) return false;
  if (commandContainsNestedShellExecution(trimmed)) return false;
  return splitShellCommandSegments(trimmed).every(segmentIsInspectOnly);
}
