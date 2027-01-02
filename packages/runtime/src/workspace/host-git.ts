/**
 * The one way the runtime itself runs `git` outside the shell sandbox.
 *
 * The shell sandbox keeps `.git/config` closed where it can, but not
 * everywhere (a repository created during a run, an escalated command, bwrap
 * and Windows gaps), and a later `git status` on the host runs whatever that
 * file names (`core.fsmonitor`, `core.hooksPath`, a diff driver). Every
 * host-side call therefore starts from the same `-c` overrides, whoever wrote
 * the config:
 *
 *  - inspect / read-only calls (status strip, diff view, file search, scans,
 *    worktree plumbing) also switch hooks off and read diffs without external
 *    diff programs or textconv;
 *  - the git tool keeps hooks, because a commit running the project's hooks is
 *    the feature, and turns off the fsmonitor only.
 *
 * What the sandboxed shell wrote into the repository's control files (config,
 * hooks, attributes) is caught lazily by the tripwire (`git-control-tripwire.ts`):
 * the git tool is gated on it (`gateGitControl`), and while it differs from
 * the accepted state, inspect calls also switch every configured filter driver
 * off, because `status` and `diff` run those.
 *
 * The git tool's commit, push and PR create run here too (`runHostProgram`):
 * the keychain, ssh keys and the `gh` login live outside the shell sandbox. They
 * run only inside {@link withHostGitApproval}, which the permission middleware
 * opens after the user's answer; a run without a permission channel never opens
 * it, so those actions refuse instead of running unasked.
 *
 * Shell ghost snapshots (`checkpoints/shell-ghost-git.ts`) extend the same
 * base with the settings that keep their private repository byte-exact, and
 * the agent's git reads with those of `git-read-hardening.ts`.
 */

import {
  execFile as execFileCallback,
  execFileSync,
  spawn,
  type ChildProcessByStdio,
  type PromiseWithChild
} from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Readable, Writable } from "node:stream";
import { promisify } from "node:util";

import { execFileLearned } from "../platform/learned-exec.js";
import { buildUserToolEnv } from "../platform/user-tool-env.js";
import type { LearnedDeadlineSpec } from "../utils/learned-deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { createGitControlFileStore, type GitControlStore } from "./git-control-store.js";
import { createGitControlTripwire } from "./git-control-tripwire.js";
import {
  createRepositoryOwnershipClaim,
  sandboxAccounts,
  windowsOwnersOf,
  windowsSetOwner
} from "./windows-repo-ownership.js";

const execFileAsync = promisify(execFileCallback);

const NEVER_RUN_FSMONITOR = ["core.fsmonitor=false"] as const;
const NEVER_RUN_HOOKS = ["core.hooksPath=/dev/null"] as const;

function configArgs(settings: readonly string[]): string[] {
  return settings.flatMap((setting) => ["-c", setting]);
}

/**
 * `key=value` settings as git's `GIT_CONFIG_COUNT` environment, which reaches git processes started by other programs.
 * Entries append after the `GIT_CONFIG_*` already in `incoming` (credential helpers, `url.insteadOf`), which keep their indices.
 */
export function configEnv(
  settings: readonly string[],
  incoming: Readonly<Record<string, string | undefined>> = {}
): Record<string, string> {
  const parsed = Number.parseInt(incoming.GIT_CONFIG_COUNT ?? "", 10);
  const base = Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
  const env: Record<string, string> = { GIT_CONFIG_COUNT: String(base + settings.length) };
  settings.forEach((setting, offset) => {
    const split = setting.indexOf("=");
    env[`GIT_CONFIG_KEY_${base + offset}`] = setting.slice(0, split);
    env[`GIT_CONFIG_VALUE_${base + offset}`] = setting.slice(split + 1);
  });
  return env;
}

/**
 * Messages and sorting in English whatever the system language, so output
 * parsing never meets "Auf Branch main". `LC_ALL=C` alone suffices: gettext
 * ignores `LANGUAGE` in the C locale.
 */
export const HOST_GIT_LOCALE_ENV: Readonly<Record<string, string>> = { LC_ALL: "C", LANG: "C" };

/** The inherited environment of a host git call with {@link HOST_GIT_LOCALE_ENV} on top. */
export function hostGitEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...base, ...HOST_GIT_LOCALE_ENV };
}

/** Overrides every host-side git call carries: the repository config cannot start a daemon. */
export const HOST_GIT_BASE_CONFIG: readonly string[] = NEVER_RUN_FSMONITOR;

/** Base plus no hooks: for calls that only read or inspect. */
export const HOST_GIT_INSPECT_CONFIG: readonly string[] = [
  ...NEVER_RUN_FSMONITOR,
  ...NEVER_RUN_HOOKS
];

/** What keeps a patch from running the programs a config names for it. */
export const NO_DIFF_PROGRAMS: readonly string[] = ["--no-ext-diff", "--no-textconv"];

/** `git diff` runs a configured external program or textconv filter unless told not to. */
function withoutDiffPrograms(args: readonly string[]): string[] {
  return args[0] === "diff" ? ["diff", ...NO_DIFF_PROGRAMS, ...args.slice(1)] : [...args];
}

let controlStore: GitControlStore | undefined;

/** Keep the accepted git control fingerprint in `directory` (Mokun's config dir) across restarts. */
export function configureGitControlStore(directory: string | undefined): void {
  controlStore = directory ? createGitControlFileStore(directory) : undefined;
}

/** git spells a `safe.directory` with forward slashes on every platform. */
function safeDirectorySetting(cwd: string): string {
  return `safe.directory=${cwd.replaceAll("\\", "/")}`;
}

/**
 * Deadline of the synchronous git probes (`rev-parse`, `config --list`). They block the event
 * loop, so a learned deadline that grows with past timeouts would lengthen the block; this only
 * bounds a hung git.
 * @provenance cap
 */
const HOST_GIT_PROBE_TIMEOUT_MS = 5000;

/** Whether git accepts the repository at `toplevel` as it is: its ownership included. */
function gitAcceptsRepository(toplevel: string): boolean {
  try {
    execFileSync("git", [...configArgs(HOST_GIT_INSPECT_CONFIG), "rev-parse", "--git-dir"], {
      cwd: toplevel,
      timeout: HOST_GIT_PROBE_TIMEOUT_MS,
      stdio: "ignore",
      env: hostGitEnv()
    });
    return true;
  } catch (error) {
    noteSuppressedError("host-git.gitAcceptsRepository", error, "probe");
    return false;
  }
}

const tripwire = createGitControlTripwire(
  // Listing config runs nothing, so it also reads a repository git would refuse to work in.
  (cwd) =>
    execFileSync(
      "git",
      [
        ...configArgs([...HOST_GIT_INSPECT_CONFIG, safeDirectorySetting(cwd)]),
        "config",
        "--list",
        "--show-origin",
        "--show-scope",
        "-z"
      ],
      {
        cwd,
        encoding: "utf8",
        timeout: HOST_GIT_PROBE_TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
        env: hostGitEnv()
      }
    ),
  () => controlStore,
  createRepositoryOwnershipClaim({
    accounts: sandboxAccounts,
    gitAccepts: gitAcceptsRepository,
    ownersOf: windowsOwnersOf,
    setOwner: windowsSetOwner,
    log: (line) => console.warn(line)
  })
);

export const checkGitControl = tripwire.check;
/** First sight of a repository accepts its control files as the user's: call it before anything the agent runs can write them. */
export function baselineGitControl(cwd: string): void {
  try {
    tripwire.check(cwd);
  } catch (error) {
    noteSuppressedError("host-git.baselineGitControl", error, "best-effort");
  }
}
export const acceptGitControl = tripwire.accept;
/** Whether a host git call in `cwd` would start a hook or filter the repository names. */
export const gitRunsProjectCode = tripwire.runsProjectCode;
/** null when the git tool may run in `cwd`; otherwise the refusal it returns instead. */
export const gateGitControl = tripwire.gate;
/** {@link gateGitControl} around a git tool call; see `GitControlTripwire.run`. */
export const runBehindGitControl = tripwire.run;
/** A shell command the user allowed; see `GitControlTripwire.runAllowedCommand`. */
export const runAllowedCommand = tripwire.runAllowedCommand;

function filterDriversOff(cwd: string): string[] {
  try {
    return tripwire.neutralizingSettings(cwd);
  } catch (error) {
    noteSuppressedError("host-git.filterDriversOff", error, "best-effort");
    return [];
  }
}

/**
 * argv for an inspect / read-only call. With `cwd`, configured filter drivers
 * are off while the git control files differ from the accepted ones.
 */
export function hostGitInspectArgs(args: readonly string[], cwd?: string): string[] {
  return [
    ...configArgs(HOST_GIT_INSPECT_CONFIG),
    ...configArgs(cwd === undefined ? [] : filterDriversOff(cwd)),
    ...withoutDiffPrograms(args)
  ];
}

/** Environment a host git adds when it fetches a remote the user named: no prompt, no LFS download of smudge-filtered blobs. */
export const HOST_GIT_FETCH_ENV: Readonly<Record<string, string>> = {
  ...HOST_GIT_LOCALE_ENV,
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
  GIT_LFS_SKIP_SMUDGE: "1"
};

/**
 * argv for a clone / fetch / ls-remote of a remote the user named into a fresh
 * directory (design sources, skill packs). Inspect overrides plus
 * `protocol.file.allow`: a fetched repository's submodule must not read a local
 * path. `allowLocalFile` is for a test that points the remote at a local repo.
 */
export function hostGitFetchArgs(
  args: readonly string[],
  options: { allowLocalFile?: boolean } = {}
): string[] {
  return [
    ...configArgs([
      ...HOST_GIT_INSPECT_CONFIG,
      `protocol.file.allow=${options.allowLocalFile ? "user" : "never"}`
    ]),
    ...args
  ];
}

/** argv for the agent's git tool: project hooks still run on commit. */
export function hostGitToolArgs(args: readonly string[]): string[] {
  return [...configArgs(HOST_GIT_BASE_CONFIG), ...withoutDiffPrograms(args)];
}

export interface HostGitOptions {
  cwd?: string;
  timeout?: number;
  maxBuffer?: number;
}

/** Run an inspect / read-only git command; rejects on a non-zero exit like `execFile`. */
export function hostGit(
  args: readonly string[],
  options: HostGitOptions
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync("git", hostGitInspectArgs(args, options.cwd ?? process.cwd()), {
    ...options,
    env: hostGitEnv(),
    encoding: "utf8"
  });
}

/** {@link hostGit} for a synchronous caller (a sandbox profile built at spawn); throws on a non-zero exit. */
export function hostGitSync(args: readonly string[], options: HostGitOptions): string {
  return execFileSync("git", hostGitInspectArgs(args, options.cwd ?? process.cwd()), {
    ...options,
    env: hostGitEnv(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"]
  });
}

/** {@link hostGit} under a learned deadline (`gitDeadline`) instead of a fixed timeout. */
export function hostGitLearned(
  args: readonly string[],
  options: Omit<HostGitOptions, "timeout">,
  learn: LearnedDeadlineSpec
): Promise<{ stdout: string; stderr: string }> {
  return execFileLearned(
    "git",
    hostGitInspectArgs(args, options.cwd ?? process.cwd()),
    { ...options, env: hostGitEnv() },
    learn
  );
}

/** {@link hostGit} with raw bytes; the child stays reachable for a command that reads stdin. */
export function hostGitBuffer(
  args: readonly string[],
  options: HostGitOptions
): PromiseWithChild<{ stdout: Buffer; stderr: Buffer }> {
  return execFileAsync("git", hostGitInspectArgs(args, options.cwd ?? process.cwd()), {
    ...options,
    env: hostGitEnv(),
    encoding: "buffer"
  });
}

/** Streaming variant for a command that reads its input from stdin (`git apply`). */
export function spawnHostGit(
  args: readonly string[],
  options: { cwd: string; env?: Readonly<Record<string, string>> }
): ChildProcessByStdio<Writable, Readable, Readable> {
  return spawn("git", hostGitInspectArgs(args, options.cwd), {
    cwd: options.cwd,
    env: { ...hostGitEnv(), ...options.env },
    stdio: ["pipe", "pipe", "pipe"]
  });
}

const hostApprovals = new AsyncLocalStorage<true>();

/** Run `fn` as a call the permission plane approved to leave the OS sandbox (never a tool argument). */
export function withHostGitApproval<T>(fn: () => Promise<T>): Promise<T> {
  return hostApprovals.run(true, fn);
}

/** The refusal a host-run git action returns without the permission plane's approval; null when approved. */
export function hostGitApprovalRefusal(action: string): string | null {
  return hostApprovals.getStore() === true
    ? null
    : JSON.stringify({
        success: false,
        error: `git ${action} runs outside the sandbox and only after the user approved it; this run has no permission channel to ask. Tell the user instead of retrying.`
      });
}

/**
 * Environment of a host-run `git` / `gh`: the user's resolved PATH (a launchd
 * start has only /usr/bin:/bin), their sign-in sockets and tokens, and no
 * prompt that could wait on a terminal nobody is watching. Identity and
 * credentials come from git's own configuration. The base git overrides ride
 * in as `GIT_CONFIG_*` so the git processes `gh` starts carry them too.
 */
export function hostToolEnv(): NodeJS.ProcessEnv {
  const userEnv = buildUserToolEnv();
  return {
    ...userEnv,
    ...configEnv(HOST_GIT_BASE_CONFIG, userEnv),
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    GH_PROMPT_DISABLED: "1",
    GH_NO_UPDATE_NOTIFIER: "1",
    GIT_LITERAL_PATHSPECS: "1",
    ...HOST_GIT_LOCALE_ENV
  };
}

export interface HostProgramOptions {
  cwd: string;
  maxBuffer?: number;
  /** Fixed deadline in ms, or a learned one. */
  timeout?: number;
  learn?: LearnedDeadlineSpec;
  /** Added on top of {@link hostToolEnv} for this one call (e.g. a recovered author identity). */
  env?: Record<string, string>;
}

/** `git` (with the tool overrides: hooks stay, fsmonitor off) or `gh` on the host under {@link hostToolEnv}. */
export function runHostProgram(
  file: "git" | "gh",
  args: readonly string[],
  options: HostProgramOptions
): Promise<{ stdout: string; stderr: string }> {
  const argv = file === "git" ? hostGitToolArgs(args) : [...args];
  const { learn, env: extraEnv, ...plain } = options;
  const env = { ...hostToolEnv(), ...extraEnv };
  return learn
    ? execFileLearned(file, argv, { ...plain, env }, learn)
    : execFileAsync(file, argv, { ...plain, env, encoding: "utf8" });
}
