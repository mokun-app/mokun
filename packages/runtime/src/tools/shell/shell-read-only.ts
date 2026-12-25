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
import { realpathSync } from "node:fs";
import path from "node:path";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { shellWords, type ShellWord } from "../../sandbox/shell/shell-words.js";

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
const ENV_ASSIGNMENT_RE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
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

/**
 * Options that run another program or write a file. `long` rows are
 * `[name, minPrefix]`: the shortest abbreviation the tool accepts (GNU getopt
 * and git's parse-options take any unambiguous prefix; ripgrep takes none, so
 * its minimum is the full name). `short` letters count anywhere in a cluster
 * (`-nO`, `-ofile`).
 */
interface OptionHazards {
  readonly long: ReadonlyArray<readonly [name: string, minPrefix: number]>;
  readonly short?: string;
  /** Single-dash words that take a value (`-project`), exact. */
  readonly single?: readonly string[];
  /** Options whose value can be harmless; any other value (or form) stays a hazard. */
  readonly safeValues?: ReadonlyArray<{
    readonly long?: string;
    readonly short?: string;
    readonly ok: (value: string) => boolean;
  }>;
}

/** `-p no:<plugin>` switches a plugin off: nothing is loaded. */
const PLUGIN_OFF_RE = /^no:[A-Za-z0-9_.-]+$/;
/** A config file inside the workspace is repo code, like the test files themselves; inline JSON, `~`, absolute and `..` paths are not. */
const WORKSPACE_FILE_RE = /^(?![\\/~])[A-Za-z0-9_@.][A-Za-z0-9_@./\\-]*$/;
export const workspaceRelativeFile = (value: string): boolean =>
  WORKSPACE_FILE_RE.test(value) && !value.split(/[\\/]/).includes("..");
const CONFIG_FILE_VALUE = [{ long: "config", short: "c", ok: workspaceRelativeFile }] as const;

const GIT_HAZARDS: OptionHazards = {
  long: [
    ["ext-diff", 3],
    ["textconv", 5],
    ["output", 3],
    ["filters", 3]
  ]
};
const GIT_GREP_HAZARDS: OptionHazards = {
  long: [...GIT_HAZARDS.long, ["open-files-in-pager", 2]],
  short: "O"
};
const TOOL_HAZARDS: Readonly<Record<string, OptionHazards>> = {
  sort: {
    long: [
      ["compress-program", 2],
      ["output", 1]
    ],
    short: "o"
  },
  rg: {
    long: [
      ["pre", 3],
      ["pre-glob", 8],
      ["hostname-bin", 12]
    ]
  },
  ag: { long: [["pager", 3]] },
  tree: { long: [["output", 1]], short: "o" },
  file: { long: [["compile", 2]], short: "C" }
};
/**
 * Options of the test / lint / build runners that load code or a program
 * named by the argv (plugins, configs, setup files, test environments). A
 * runner allow rule covers a call only when none is present; the repo's own
 * code behind the default config stays covered. Path-valued options
 * (`--root`, `-project`) are judged by where their value points.
 */
const JEST_LOADERS: OptionHazards = {
  long: [
    "config",
    "globalSetup",
    "global-setup",
    "globalTeardown",
    "global-teardown",
    "setupFiles",
    "setup-files",
    "setupFilesAfterEnv",
    "setup-files-after-env",
    "testEnvironment",
    "test-environment",
    "testRunner",
    "test-runner",
    "preset",
    "transform",
    "reporters",
    "resolver",
    "runner",
    "snapshotResolver",
    "snapshot-resolver",
    "testSequencer",
    "test-sequencer",
    "watchPlugins",
    "watch-plugins"
  ].map((name) => [name, name.length] as const),
  short: "c"
};
export const RUNNER_OPTION_HAZARDS: Readonly<Record<string, OptionHazards>> = {
  pytest: {
    long: [["override-ini", 3]],
    short: "pco",
    safeValues: [{ short: "p", ok: (value) => PLUGIN_OFF_RE.test(value) }]
  },
  jest: { ...JEST_LOADERS, safeValues: CONFIG_FILE_VALUE },
  vitest: {
    safeValues: CONFIG_FILE_VALUE,
    long: [
      ["config", 3],
      ["globalSetup", 11],
      ["setupFiles", 10],
      ["environment", 11]
    ],
    short: "c"
  },
  tsc: { long: [] },
  eslint: {
    long: [
      ["plugin", 6],
      ["rulesdir", 8],
      ["parser", 6],
      ["resolve-plugins-relative-to", 27],
      ["config", 6],
      ["init", 4]
    ],
    short: "c",
    safeValues: CONFIG_FILE_VALUE
  },
  prettier: {
    long: [
      ["plugin", 6],
      ["plugin-search-dir", 17],
      ["config", 6]
    ]
  },
  mypy: {
    long: [
      ["config-file", 3],
      ["python-executable", 3],
      ["shadow-file", 3]
    ]
  },
  black: { long: [] },
  flake8: {
    long: [
      ["config", 3],
      ["append-config", 3]
    ]
  },
  rubocop: {
    long: [
      ["require", 3],
      ["plugin", 3],
      ["config", 3]
    ],
    short: "rc"
  },
  swiftlint: { long: [] },
  "golangci-lint": { long: [["config", 6]], short: "c" },
  xcodebuild: { long: [], single: ["-xcconfig", "-toolchain", "-testPlan"] },
  ruff: { long: [] },
  dotnet: {
    long: [
      ["test-adapter-path", 17],
      ["settings", 8]
    ]
  }
};

/** An argument value naming a place outside the workspace: absolute elsewhere, `~`, or a `..` climb. */
function pointsOutsideWorkspace(arg: string, workspaceRoot: string | undefined): boolean {
  const value = arg.startsWith("-") ? arg.slice(arg.indexOf("=") + 1) : arg;
  if (arg.startsWith("-") && !arg.includes("=")) return false;
  if (value.startsWith("~")) return true;
  const absolute = path.isAbsolute(value);
  if (!absolute && !value.split(/[\\/]/).includes("..")) return false;
  if (workspaceRoot === undefined) return true;
  const relative = path.relative(workspaceRoot, path.resolve(workspaceRoot, value));
  return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
}

/** `dotnet test /p:Name=value`: MSBuild's slash switch, not a path, while the value names no path. */
function isMsbuildPropertySwitch(program: string, text: string): boolean {
  return program === "dotnet" && /^\/(?:p|property):[A-Za-z0-9_.]+=[^/\\~$`]*$/i.test(text);
}

/**
 * True when a segment runs a known runner with a loader option, an argument
 * outside the workspace, or an expansion that could spell either — a stored
 * runner grant must not cover it.
 */
export function runnerCallLoadsForeignCode(segment: string, workspaceRoot?: string): boolean {
  const words = shellWords(segment);
  const first = words.find((word) => !ENV_ASSIGNMENT_RE.test(word.text));
  if (!first) return false;
  const program = first.text.slice(first.text.lastIndexOf("/") + 1);
  if (!Object.hasOwn(RUNNER_OPTION_HAZARDS, program)) return false;
  const args = words.slice(words.indexOf(first) + 1);
  if (args.some(expandsToUnknownText)) return true;
  const texts = args.map((word) => word.text);
  return (
    hasHazardousOption(texts, RUNNER_OPTION_HAZARDS[program]) ||
    texts.some(
      (text) =>
        !isMsbuildPropertySwitch(program, text) && pointsOutsideWorkspace(text, workspaceRoot)
    )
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
  const unquoted = segment.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''");
  const stripped = unquoted
    .replace(/[0-9&]?>>?\s*\/dev\/null\b/g, "")
    .replace(/[0-9]?>&(?:[0-9]+|-)(?![^\s;&|])/g, "");
  return stripped.includes(">");
}

function abbreviatesLongOption(name: string, option: string, minPrefix: number): boolean {
  return name.length >= minPrefix && option.startsWith(name);
}

/** How many words a hazard-listed option with a harmless value spans (0: not such an option). */
function safeOptionValue(arg: string, next: string | undefined, hazards: OptionHazards): number {
  for (const { long, short, ok } of hazards.safeValues ?? []) {
    if (long !== undefined && arg === `--${long}`) return next !== undefined && ok(next) ? 2 : 0;
    if (long !== undefined && arg.startsWith(`--${long}=`)) {
      return ok(arg.slice(long.length + 3)) ? 1 : 0;
    }
    if (short !== undefined && arg === `-${short}`) return next !== undefined && ok(next) ? 2 : 0;
    if (short !== undefined && arg.startsWith(`-${short}`) && !arg.startsWith("--")) {
      return ok(arg.slice(2)) ? 1 : 0;
    }
  }
  return 0;
}

function hasHazardousOption(args: readonly string[], hazards: OptionHazards | undefined): boolean {
  if (!hazards) return false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--") return false;
    const consumed = safeOptionValue(arg, args[i + 1], hazards);
    if (consumed > 0) {
      i += consumed - 1;
      continue;
    }
    if (hazards.single?.includes(arg.split("=")[0]!)) return true;
    if (arg.startsWith("--")) {
      const name = arg.slice(2).split("=")[0]!;
      if (hazards.long.some(([option, min]) => abbreviatesLongOption(name, option, min))) {
        return true;
      }
    } else if (hazards.short && arg.startsWith("-")) {
      if ([...hazards.short].some((letter) => arg.includes(letter, 1))) return true;
    }
  }
  return false;
}

/** `$VAR`, `$(…)`, backticks and brace lists can spell any option at run time; a glob cannot start one. */
function expandsToUnknownText(word: ShellWord): boolean {
  return word.expands && /[$`{]/.test(word.text);
}

/** The program a segment runs and its arguments; null when it cannot be named with certainty. */
export function parseShellInvocation(
  segment: string
): { name: string; args: string[]; argsExpand: boolean } | null {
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
  return {
    name: command.text.slice(slashAt + 1).toLowerCase(),
    args: words.slice(i + 1).map((word) => word.text),
    argsExpand: words.slice(i + 1).some(expandsToUnknownText)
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

/** Inspect-only tools that report the machine or other processes rather than files of the project. */
const HOST_STATE_READERS = new Set(["printenv", "ps", "lsof", "df", "du", "id", "whoami"]);
const REDIRECT_PREFIX_RE = /^\d*[<>]+&?/;

/** The place `candidate` really is: its nearest existing ancestor resolved through symlinks, the rest appended. */
function realPlaceOf(candidate: string): string {
  const tail: string[] = [];
  let current = candidate;
  for (;;) {
    try {
      return path.join(realpathSync.native(current), ...tail);
    } catch (error) {
      noteSuppressedError("shell-read-only.realPlaceOf", error, "probe");
      const parent = path.dirname(current);
      if (parent === current) return candidate;
      tail.unshift(path.basename(current));
      current = parent;
    }
  }
}

function insideAnyRoot(place: string, roots: readonly string[]): boolean {
  return roots.some((root) => {
    const relative = path.relative(root, place);
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  });
}

/**
 * True when the command is provably read-only AND every place it names stays
 * inside the given folders: the directory the line starts in, path operands,
 * `cd` targets (the folder later operands are read from, so each is checked
 * against every folder the line can be in) and symlinks. Host-state readers,
 * expansions and a bare `cd` do not qualify — the line then asks as before.
 */
export function isReadOnlyWithinRoots(
  command: string,
  roots: readonly string[],
  startDirectory: string | undefined = roots[0]
): boolean {
  if (roots.length === 0 || !startDirectory || !isProvablyReadOnlyShellCommand(command)) {
    return false;
  }
  const realRoots = roots.map((root) => realPlaceOf(path.resolve(root)));
  const start = realPlaceOf(path.resolve(realRoots[0]!, startDirectory));
  if (!insideAnyRoot(start, realRoots)) return false;
  const calls = splitShellCommandSegments(command.trim()).map(parseShellInvocation);
  const dirs = [start];
  for (const call of calls) {
    if (!call || call.argsExpand || HOST_STATE_READERS.has(call.name)) return false;
    if (call.name !== "cd") continue;
    const target = call.args.find((arg) => !arg.startsWith("-"));
    if (call.args.length !== 1 || target === undefined || target.startsWith("~")) return false;
    if (GLOB_RE.test(target)) return false;
    const place = realPlaceOf(path.resolve(dirs[dirs.length - 1]!, target));
    if (!insideAnyRoot(place, realRoots)) return false;
    dirs.push(place);
  }
  return calls.every((call) =>
    call!.args.every((arg) => {
      if (followsLinks(call!.name, arg)) return false;
      const value = operandPath(arg);
      if (value === undefined || value === "" || value === "/dev/null") return true;
      // A glob expands only in the shell, so its matches (and a symlink among
      // them) are never seen here.
      if (value.startsWith("~") || GLOB_RE.test(value)) return false;
      return dirs.every((dir) => insideAnyRoot(realPlaceOf(path.resolve(dir, value)), realRoots));
    })
  );
}

const GLOB_RE = /[*?[]/;

/**
 * Flags that make a reader follow symlinks or walk into them: grep `-R`,
 * `-L`/`-H` of ls / find / rg, tree `-l`, the long `--dereference` / `--follow`.
 * A link inside the folder may point anywhere, so such a line is not proven.
 */
function followsLinks(command: string, arg: string): boolean {
  if (/^--(?:dereference|follow)/.test(arg)) return true;
  if (!/^-[A-Za-z]/.test(arg) || arg.startsWith("--")) return false;
  const letters = arg.slice(1).split("=")[0]!;
  return /[RLH]/.test(letters) || (command === "tree" && letters.includes("l"));
}

/**
 * The path an argument may name: an operand, the value of `--opt=value`, a
 * redirect target, or a short option's attached value (`-f/etc/hosts`); a bare
 * flag names none.
 */
function operandPath(arg: string): string | undefined {
  if (!arg.startsWith("-")) return arg.replace(REDIRECT_PREFIX_RE, "");
  if (arg.includes("=")) return arg.slice(arg.indexOf("=") + 1);
  if (!arg.startsWith("--") && arg.length > 2 && /[/~.]/.test(arg.slice(2))) return arg.slice(2);
  return undefined;
}
