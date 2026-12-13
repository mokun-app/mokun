import { existsSync } from "node:fs";
import path from "node:path";

let cachedAgentShell: string | undefined;

/** Clear cached shell path (tests). */
export function resetAgentShellExecutableCache(): void {
  cachedAgentShell = undefined;
}

/**
 * Windows agent shell: Git Bash from a machine-wide Git install (the POSIX
 * shell the agent's commands are written for, and reachable by the
 * `srt-sandbox` account — per-user installs are not), else `cmd.exe`.
 */
export function resolveWindowsAgentShell(
  env: NodeJS.ProcessEnv = process.env,
  exists: (candidate: string) => boolean = existsSync
): string {
  const programDirs = [env.ProgramW6432, env.ProgramFiles, env["ProgramFiles(x86)"]].filter(
    (dir): dir is string => typeof dir === "string" && dir.length > 0
  );
  for (const dir of [...new Set(programDirs)]) {
    const bash = path.win32.join(dir, "Git", "bin", "bash.exe");
    if (exists(bash)) return bash;
  }
  return path.win32.join(env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe");
}

/**
 * Shell for `shell_exec` / `shell_start` spawn (`-c` non-interactive).
 * macOS: zsh when present (NO_NOMATCH preamble). Linux/containers: bash/sh.
 * Windows: see {@link resolveWindowsAgentShell}.
 * Override: `MOKUN_AGENT_SHELL=/path/to/shell`.
 */
export function resolveAgentShellExecutable(): string {
  if (cachedAgentShell) return cachedAgentShell;

  const fromEnv = process.env.MOKUN_AGENT_SHELL?.trim();
  if (fromEnv && existsSync(fromEnv)) {
    cachedAgentShell = fromEnv;
    return fromEnv;
  }

  if (process.platform === "win32") {
    cachedAgentShell = resolveWindowsAgentShell();
    return cachedAgentShell;
  }

  if (process.platform === "darwin" && existsSync("/bin/zsh")) {
    cachedAgentShell = "/bin/zsh";
    return cachedAgentShell;
  }

  if (existsSync("/bin/bash")) {
    cachedAgentShell = "/bin/bash";
    return cachedAgentShell;
  }

  if (existsSync("/bin/sh")) {
    cachedAgentShell = "/bin/sh";
    return cachedAgentShell;
  }

  cachedAgentShell = "/bin/zsh";
  return cachedAgentShell;
}

/** `cmd.exe` takes `/d /s /c <command>` and cmd quoting, not `-c`. */
export function isCmdShell(shellPath: string): boolean {
  return shellName(shellPath) === "cmd";
}

/** `zsh`, `bash`, `cmd` …: the program name without folder or `.exe`. */
function shellName(shellPath: string): string {
  return path.win32
    .basename(shellPath)
    .toLowerCase()
    .replace(/\.exe$/, "");
}

/**
 * How the shell tools describe the agent shell to the model, taken from the
 * same resolution that spawns it: the invocation and the syntax notes that
 * differ between dialects. A model on Windows is told it writes for cmd.exe
 * or Git Bash, not for the zsh the macOS text names.
 */
export interface AgentShellDialect {
  /** Completes "Runs via … from the workspace cwd". */
  invocation: string;
  /** shell_exec: quoting and syntax notes. */
  execNotes: string;
  /** shell_start: the short quoting note. */
  startNotes: string;
}

const POSIX_QUOTING =
  "Quote URLs/braces (`curl 'https://x/{id}'`); `2>&1` and `|` are valid shell syntax.";
const POSIX_START_QUOTING = "Quote URLs/braces; `2>&1` redirection is fine.";

export function agentShellDialect(
  shellPath: string = resolveAgentShellExecutable()
): AgentShellDialect {
  const name = shellName(shellPath);
  if (name === "cmd") {
    return {
      invocation: "Windows `cmd.exe /d /s /c`",
      execNotes:
        "This is the Windows Command Prompt, not a POSIX shell: variables are %NAME%, quote with double quotes, chain with && and ||, and list, read and search with dir, type and findstr (there is no ls, cat, grep or single-quote quoting). `2>&1` and `|` work.",
      startNotes: "Quote with double quotes (cmd.exe); `2>&1` redirection is fine."
    };
  }
  if (name === "bash" && path.win32.isAbsolute(shellPath) && /^[a-z]:/i.test(shellPath)) {
    return {
      invocation: "Git Bash (`bash -c`) on Windows",
      execNotes: `POSIX syntax works as in bash; Windows drives are /c/…, and Windows programs (node, npm, git, python) run as usual. ${POSIX_QUOTING}`,
      startNotes: POSIX_START_QUOTING
    };
  }
  // macOS and Linux share one text: the frozen chat-surface fingerprints are
  // the same on both hosts.
  return {
    invocation: "`/bin/zsh -c`",
    execNotes: `${POSIX_QUOTING} Dynamic route dirs like \`app/[slug]\` are fine (agent zsh uses \`NO_NOMATCH\`).`,
    startNotes: POSIX_START_QUOTING
  };
}

const NAMES_PYTHON = /(?:^|[^\w.-])python(?![\w.-])/;
const NAMES_PIP = /(?:^|[^\w.-])pip(?![\w.-])/;

/**
 * `python` / `pip` that cannot run in the agent shell fall back to python3:
 * macOS ships no `python`, and a sandboxed spawn can deny one that exists
 * ("permission denied: python", exit 126, while
 * python3 works). Only when the command names them, and only when the real
 * one fails a no-op run — a working `python` (venv, conda) stays in charge.
 */
function pythonFallbackPrelude(command: string): string[] {
  const lines: string[] = [];
  if (NAMES_PYTHON.test(command)) {
    lines.push(`command python -c '' >/dev/null 2>&1 || python() { python3 "$@"; }`);
  }
  if (NAMES_PIP.test(command)) {
    lines.push(`command pip --version >/dev/null 2>&1 || pip() { python3 -m pip "$@"; }`);
  }
  return lines;
}

/**
 * Under pipefail a writer that got SIGPIPE because its reader (`head`) had
 * enough makes the whole pipeline exit 141. The shell knows which stage said
 * what, the runtime only sees the final code, so the shell settles it at exit:
 * when the LAST pipeline's final stage succeeded, a 141 from an earlier stage is
 * the intended end of the pipeline and the exit becomes the rightmost earlier
 * stage that failed for another reason (else 0). Any other 141 — a bare
 * command, the final stage itself, an explicit later statement — stays 141.
 * A writer that failed before being cut off cannot be told apart from one that
 * was only cut off; that stays a success. The trap does not run inside `( … )`
 * or `$( … )`, so a trailing one is settled by the result interpreter
 * (`endsInNestedPipeline`); a command that installs its own EXIT trap replaces
 * this one.
 */
const SIGPIPE_EXIT_TRAP_BODY = [
  'if [ "$mokun_st" = 141 ]; then mokun_rc=0; mokun_last=;',
  'for mokun_s in "${mokun_ps[@]}"; do mokun_last=$mokun_s;',
  '[ "$mokun_s" = 0 ] || [ "$mokun_s" = 141 ] || mokun_rc=$mokun_s; done;',
  '[ "$mokun_last" = 0 ] && exit "$mokun_rc"; fi'
].join(" ");

/** `captureStages` is the shell's own spelling of "copy the last pipeline's statuses". */
function sigpipeExitTrap(captureStages: string): string {
  return `trap 'mokun_st=$? ${captureStages}; ${SIGPIPE_EXIT_TRAP_BODY}' EXIT`;
}

/**
 * Agent shell preamble: reduce foot-guns without killing intentional syntax.
 *
 * - NO_NOMATCH (zsh only): unmatched `*` and Next.js routes stay literal.
 * - NO_BG_NICE (zsh only): a background job is not re-niced. The sandbox
 *   denies `nice(5)` and zsh then prints "operation not permitted" into the
 *   output, which reads as a sandbox denial of the command itself.
 * - SH_WORD_SPLIT (zsh only): an unquoted `$CLI` holding `src/tool -p 1`
 *   splits into words as in bash and sh, the shells models write for;
 *   without it zsh runs the whole value as one command name.
 * - pipefail (zsh/bash): a pipeline fails when any stage fails, not only the
 *   last — without it `tsc | head` exits 0 when tsc fails. sh/dash has no
 *   pipefail, so those shells stay untouched.
 * - SIGPIPE exit trap (zsh/bash): see `SIGPIPE_EXIT_TRAP_BODY`.
 */
export function wrapAgentShellCommand(command: string, shellPath?: string): string {
  const shell = shellPath ?? resolveAgentShellExecutable();
  if (isCmdShell(shell) || /(?:pwsh|powershell)(?:\.exe)?$/i.test(shell)) return command;
  const prelude = [
    ...(shellName(shell) === "zsh"
      ? [
          "setopt NO_NOMATCH NO_BG_NICE SH_WORD_SPLIT pipefail 2>/dev/null",
          sigpipeExitTrap("mokun_ps=($pipestatus)")
        ]
      : shellName(shell) === "bash"
        ? ["set -o pipefail", sigpipeExitTrap('mokun_ps=("${PIPESTATUS[@]}")')]
        : []),
    ...pythonFallbackPrelude(command)
  ];
  return prelude.length ? `${prelude.join("\n")}\n${command}` : command;
}

export function agentShellSpawnArgv(wrappedCommand: string, shellPath?: string): string[] {
  const shell = shellPath ?? resolveAgentShellExecutable();
  if (isCmdShell(shell)) return [shell, "/d", "/s", "/c", wrappedCommand];
  return posixShellCommandArgv(shell, wrappedCommand);
}

/**
 * `<shell> -c <command>`, for bash with `--norc`: a `bash -c` whose stdin is a
 * socket (Node's child pipes are socketpairs) takes itself for an sshd session
 * and sources `~/.bashrc`, which the sandbox hides (a "Permission denied" line
 * on every command) and which outside it would run the user's interactive setup.
 */
export function posixShellCommandArgv(shell: string, command: string): string[] {
  return shellName(shell) === "bash" ? [shell, "--norc", "-c", command] : [shell, "-c", command];
}

/** cmd.exe argument quoting: wrap when it holds whitespace or metacharacters, double inner quotes. */
export function quoteCmdShellArg(value: string): string {
  if (value.length > 0 && !/[\s"&|<>^%()]/.test(value)) return value;
  return `"${value.replaceAll('"', '""')}"`;
}
