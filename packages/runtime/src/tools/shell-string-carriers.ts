/**
 * Programs that run another command (wrappers), programs that hand a string
 * argument to a shell, and programs that merely
 * NAME a command word without running it. The one declaration both readers of
 * a command line share: the permission-rule matcher (`permissions/shell-rule-
 * match.ts`) and the destructive-command table (`shell-safety-commands.ts`).
 * A quoted string is read as a command only where one of these runs it; prose
 * in a commit message or a `grep` pattern is an argument.
 */

import { globalOptionsOf } from "./shell-global-options.js";

/**
 * Depth cap for `bash -c` / `eval` strings nested in each other.
 * @provenance cap
 */
export const MAX_INLINE_CODE_DEPTH = 4;

/** Programs that hand one of their string arguments to a shell (`ssh host 'cmd'`). */
const SHELL_STRING_PROGRAMS = new Set([
  "eval",
  "flock",
  "parallel",
  "runuser",
  "script",
  "sg",
  "ssh",
  "su",
  "watch"
]);

function basenameLower(token: string): string {
  const unescaped = token.replace(/^\\+/, "");
  return (
    unescaped.includes("/") ? (unescaped.split("/").pop() ?? unescaped) : unescaped
  ).toLowerCase();
}

/** Wrappers that run their arguments as the command (after their own options). */
export const PASS_THROUGH_WRAPPERS = new Set([
  "builtin",
  "busybox",
  "caffeinate",
  "chroot",
  "command",
  "doas",
  "env",
  "exec",
  "flock",
  "ionice",
  "nice",
  "nohup",
  "parallel",
  "setsid",
  "ssh",
  "stdbuf",
  "sudo",
  "taskset",
  "time",
  "timeout",
  "unbuffer",
  "watch",
  "xargs"
]);

/** Wrapper options that consume the following word. */
export const WRAPPER_VALUE_OPTIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  sudo: new Set([
    "-u",
    "-g",
    "-C",
    "-D",
    "-h",
    "-p",
    "-r",
    "-t",
    "-U",
    "-T",
    "--user",
    "--group",
    "--chdir",
    "--host",
    "--prompt",
    "--role",
    "--type",
    "--other-user",
    "--close-from",
    "--command-timeout"
  ]),
  doas: new Set(["-u", "-C"]),
  env: new Set(["-u", "-C", "-P", "-S", "-a", "--unset", "--chdir", "--split-string", "--argv0"]),
  exec: new Set(["-a"]),
  nice: new Set(["-n", "--adjustment"]),
  time: new Set(["-f", "-o", "--format", "--output"]),
  timeout: new Set(["-s", "-k", "--signal", "--kill-after"]),
  ionice: new Set(["-c", "-n", "-p", "--class", "--classdata", "--pid"]),
  stdbuf: new Set(["-i", "-o", "-e", "--input", "--output", "--error"]),
  caffeinate: new Set(["-t", "-w"]),
  watch: new Set(["-n", "--interval"]),
  flock: new Set(["-w", "-E", "--timeout", "--wait", "--conflict-exit-code"]),
  taskset: new Set(["-c", "--cpu-list"]),
  chroot: new Set(["--userspec", "--groups"]),
  ssh: new Set([
    "-p",
    "-i",
    "-l",
    "-o",
    "-F",
    "-J",
    "-L",
    "-R",
    "-D",
    "-b",
    "-c",
    "-E",
    "-e",
    "-S",
    "-W",
    "-B",
    "-w"
  ]),
  parallel: new Set([
    "-j",
    "--jobs",
    "-n",
    "--max-args",
    "-N",
    "-S",
    "--sshlogin",
    "-a",
    "--arg-file",
    "-P"
  ]),
  xargs: new Set([
    "-I",
    "-n",
    "-P",
    "-L",
    "-d",
    "-E",
    "-s",
    "-a",
    "--max-args",
    "--max-procs",
    "--max-lines",
    "--max-chars",
    "--delimiter",
    "--eof",
    "--arg-file"
  ])
};

/** Wrappers whose first non-option word is not the command (`taskset MASK cmd`, `ssh HOST cmd`). */
export const WRAPPER_LEADING_OPERANDS: Readonly<Partial<Record<string, number>>> = {
  chroot: 1,
  flock: 1,
  ssh: 1,
  taskset: 1
};

/** Index of the first word after leading assignments and pass-through wrappers. */
export function skipAssignmentsAndWrappers(tokens: readonly string[], start: number): number {
  let i = start;
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) {
      i += 1;
      continue;
    }
    const wrapper = basenameLower(token);
    if (!PASS_THROUGH_WRAPPERS.has(wrapper)) break;
    i += 1;
    if (wrapper === "command" && /^-[pVv]*[Vv][pVv]*$/.test(tokens[i] ?? "")) return tokens.length;
    const valueOptions = WRAPPER_VALUE_OPTIONS[wrapper];
    let operands = WRAPPER_LEADING_OPERANDS[wrapper] ?? 0;
    while (i < tokens.length && tokens[i]!.startsWith("-")) {
      const option = tokens[i]!;
      i += 1;
      if (option === "--") break;
      if (valueOptions?.has(option)) {
        i += 1;
        // `taskset -c LIST cmd`: the list stands in for the mask operand.
        if (wrapper === "taskset") operands = 0;
      }
    }
    // `timeout 5 cmd`: the duration precedes the command.
    if (wrapper === "timeout" && /^\d/.test(tokens[i] ?? "")) i += 1;
    i += operands;
  }
  return i;
}

/** Shells that run the code given to them. */
export const SHELL_PROGRAMS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);

/** `find` actions that run a command: its words follow up to a `;` or `+`. */
export const FIND_EXEC_ACTIONS = new Set(["-exec", "-execdir", "-ok", "-okdir"]);

/** Programs whose `-c` option takes a shell string (`su -c '…'`); a shell's own `-c` ends at `--`, after which `-c` is a file name. */
const OPTION_STRING_PROGRAMS = new Set([...SHELL_PROGRAMS, "runuser", "script", "sg", "su"]);

/** Programs that take a command line as operands, with the options that consume a value. */
const COMMAND_OPERAND_PROGRAMS: Readonly<
  Record<string, { values: ReadonlySet<string>; verbs?: ReadonlySet<string> }>
> = {
  tmux: {
    values: new Set("-t -s -n -c -e -F -x -y -L -S -f -T".split(" ")),
    verbs: new Set(
      "new-session new new-window neww split-window splitw respawn-pane respawnp run-shell run send-keys send".split(
        " "
      )
    )
  },
  screen: { values: new Set("-S -t -c -p -h -T -e -s -L".split(" ")) }
};

/** `args` from the first operand on: leading options (and the values of short clusters ending in a value option) are stepped over. */
function fromFirstOperand(args: readonly string[], values: ReadonlySet<string>): string[] {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--") return args.slice(i + 1);
    if (!arg.startsWith("-") || arg === "-") return args.slice(i);
    if (!arg.startsWith("--") && values.has(`-${arg.slice(-1)}`)) i += 1;
  }
  return [];
}

const shellQuote = (word: string): string =>
  /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`;

/** The `-c` string of a shell-like program: the option must precede any operand or `--`. */
function optionString(args: readonly string[]): string[] {
  for (const [i, arg] of args.entries()) {
    if (/^-[A-Za-z]*c$/.test(arg) || /^--(command|cmd)$/.test(arg)) {
      return args[i + 1] === undefined ? [] : [args[i + 1]!];
    }
    if (!arg.startsWith("-") || arg === "--") break;
  }
  return [];
}

/** Command lines of `find`'s `-exec`-style actions. */
function findExecLines(args: readonly string[]): string[][] {
  const lines: string[][] = [];
  for (let i = 0; i < args.length; i += 1) {
    if (!FIND_EXEC_ACTIONS.has(args[i]!)) continue;
    const end = args.findIndex((arg, j) => j > i && (arg === ";" || arg === "+"));
    lines.push(args.slice(i + 1, end === -1 ? args.length : end));
  }
  return lines;
}

/**
 * The strings a command line hands to something that runs them as shell: what
 * follows `ssh HOST` / `watch` as one command line, the `-c` string of a shell,
 * `su` and its kin (also inside `find -exec`), and the command a terminal
 * multiplexer starts or types (`tmux new-session`, `send-keys`, `screen -dm`).
 * `eval` and the unit-level `sh -c` are also read by `expandShellCommandSegments`.
 */
export function executedShellStrings(words: readonly string[]): string[] {
  const at = skipAssignmentsAndWrappers(words, 0);
  if (at >= words.length) return [];
  const carriers = new Set(words.slice(0, at).map(basenameLower));
  if (carriers.has("ssh") || carriers.has("watch")) return [words.slice(at).join(" ")];
  const head = basenameLower(words[at]!);
  const args = words.slice(at + 1);
  if (head === "find") return findExecLines(args).flatMap(executedShellStrings);
  if (OPTION_STRING_PROGRAMS.has(head)) return optionString(args);
  const multiplexer = Object.hasOwn(COMMAND_OPERAND_PROGRAMS, head)
    ? COMMAND_OPERAND_PROGRAMS[head]
    : undefined;
  if (!multiplexer) return [];
  const operands = fromFirstOperand(args, multiplexer.values);
  if (!multiplexer.verbs) return operands.length > 0 ? [operands.map(shellQuote).join(" ")] : [];
  if (!multiplexer.verbs.has(operands[0] ?? "")) return [];
  const command = fromFirstOperand(operands.slice(1), multiplexer.values);
  return command.length > 0 ? [command.join(" ")] : [];
}

/**
 * True when `texts[index]` is a spaced string that a shell-running form
 * executes: the word after a `-c`-style option (`sh -c`, `su -c`, `script -qc`,
 * `kubectl exec … -- sh -c`), or any spaced word behind `ssh` / `su` / `watch`
 * / `eval`.
 */
export function isShellStringArgument(texts: readonly string[], index: number): boolean {
  if (index === 0 || !/\s/.test(texts[index]!)) return false;
  const previous = texts[index - 1]!;
  if (/^-[A-Za-z]*c$/.test(previous) || /^--(command|cmd)$/.test(previous)) return true;
  for (let i = 0; i < index; i += 1) {
    if (SHELL_STRING_PROGRAMS.has(basenameLower(texts[i]!))) return true;
  }
  return false;
}

/** Programs that take a command NAME as an argument and only describe it. */
const INFORMATIONAL_PROGRAMS = new Set([
  "apropos",
  "help",
  "info",
  "man",
  "tldr",
  "type",
  "whatis",
  "whence",
  "where",
  "whereis",
  "which"
]);

/** Subcommand dispatchers outside the global-options declaration. */
const OTHER_DISPATCHERS = new Set([
  "apt",
  "apt-get",
  "brew",
  "bundle",
  "conda",
  "dnf",
  "dotnet",
  "flatpak",
  "gem",
  "go",
  "nix",
  "pip",
  "pip3",
  "pipx",
  "poetry",
  "port",
  "snap",
  "systemctl",
  "uv",
  "yum"
]);

/** Verbs of a dispatcher whose later operands are a command the dispatcher runs. */
const DISPATCHER_RUNNING_VERBS: Readonly<Record<string, ReadonlySet<string>>> = {
  docker: new Set(["exec", "run"]),
  podman: new Set(["exec", "run"]),
  kubectl: new Set(["exec", "run", "debug"]),
  git: new Set(["foreach", "run"]),
  npm: new Set(["exec", "x"]),
  pnpm: new Set(["dlx", "exec"]),
  yarn: new Set(["dlx", "exec"])
};

export type CommandWordContext =
  | { kind: "program" }
  | { kind: "informational" | "dispatcher"; program: string };

/** What the program `name` does with a later word that spells a command. */
export function commandWordContext(name: string, informationalLookup: boolean): CommandWordContext {
  const program = basenameLower(name);
  if (informationalLookup || INFORMATIONAL_PROGRAMS.has(program)) {
    return { kind: "informational", program };
  }
  if (globalOptionsOf(program) || OTHER_DISPATCHERS.has(program)) {
    return { kind: "dispatcher", program };
  }
  return { kind: "program" };
}

/** True when `word` makes the dispatcher `program` run the operands after it. */
export function runsFollowingOperands(program: string, word: string): boolean {
  if (word === "--") return true;
  const verbs = Object.hasOwn(DISPATCHER_RUNNING_VERBS, program)
    ? DISPATCHER_RUNNING_VERBS[program]
    : undefined;
  return verbs?.has(word.toLowerCase()) ?? false;
}
