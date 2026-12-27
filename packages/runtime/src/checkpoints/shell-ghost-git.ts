/**
 * The git runner of the shell ghost store: every private command runs with the
 * user's hooks, filters and content conversion off.
 */
import {
  type LearnedDeadlineSpec,
  startLearnedDeadline,
  describeCut
} from "../utils/learned-deadline.js";
import { GIT_READ_CONFIG } from "../workspace/git-read-hardening.js";
import { HOST_GIT_LOCALE_ENV } from "../workspace/host-git.js";
import { spawn } from "node:child_process";
import { gitDeadline } from "../platform/learned-exec.js";

export interface GitRun {
  code: number;
  stdout: string;
  stderr: string;
}

export interface GitRunOptions {
  cwd: string;
  env?: Record<string, string>;
  input?: string;
  maxBuffer?: number;
  timeoutMs?: number;
  /** A learned deadline instead of the fixed `timeoutMs`. */
  learn?: LearnedDeadlineSpec;
}

export interface GhostRepo {
  /** The workspace's snapshot repository folder, in its project state dir. */
  ghostDir: string;
  /** Private git dir — never the user's. */
  gitDir: string;
  /** Work tree git sees: the user's checkout top level, or the workspace root. */
  workTree: string;
  /** Workspace root relative to `workTree` ("" when equal), `/`-separated. */
  scope: string;
  /** Persistent stat-cache index: the state after the previous snapshot. */
  cacheIndex: string;
}

/** Settings that would make a private command run user code, rewrite bytes, or write outside it. */
const CONFIG_OVERRIDES = [
  ...GIT_READ_CONFIG,
  "core.autocrlf=false",
  "core.safecrlf=false",
  "core.untrackedCache=false",
  "core.splitIndex=false",
  "index.sparse=false",
  "gc.auto=0",
  "maintenance.auto=false"
].flatMap((setting) => ["-c", setting]);

// @provenance prior starting deadline of the learned git deadline (`gitDeadline`)
const GHOST_COMMAND_TIMEOUT_MS = 30_000;
/**
 * Cap: the longest a snapshot may stall the shell command it sits in front of.
 * @provenance cap
 */
export const GHOST_COMMAND_CEILING_MS = 60_000;

function sanitizedEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("GIT_")) env[key] = value;
  }
  return {
    ...env,
    GIT_OPTIONAL_LOCKS: "0",
    GIT_TERMINAL_PROMPT: "0",
    GIT_LITERAL_PATHSPECS: "1",
    ...HOST_GIT_LOCALE_ENV,
    ...extra
  };
}

/** Run git without a shell; never throws for a non-zero exit (spawn failures reject). */
export function runGit(args: readonly string[], options: GitRunOptions): Promise<GitRun> {
  const maxBuffer = options.maxBuffer ?? 64 * 1024 * 1024;
  const learned = options.learn ? startLearnedDeadline(options.learn) : undefined;
  return new Promise((resolve, reject) => {
    const child = spawn("git", [...CONFIG_OVERRIDES, ...args], {
      cwd: options.cwd,
      env: sanitizedEnv(options.env),
      stdio: ["pipe", "pipe", "pipe"]
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let failure: Error | null = null;
    const timer = setTimeout(
      () => {
        const cut = learned ? ` (${describeCut(learned.deadline)})` : "";
        failure = new Error(`git ${args[0]} timed out${cut}`);
        learned?.settle("timeout");
        child.kill("SIGKILL");
      },
      learned?.deadline.ms ?? options.timeoutMs ?? 120_000
    );
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBuffer) {
        failure = new Error(`git ${args[0]} output exceeded ${maxBuffer} bytes`);
        child.kill("SIGKILL");
        return;
      }
      out.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (err.length < 64) err.push(chunk);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      learned?.settle("error");
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      learned?.settle(failure ? "error" : "ok");
      if (failure) return reject(failure);
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8")
      });
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.input ?? "");
  });
}

/** Run a private ghost command; a non-zero exit is an error. */
export async function ghostGit(
  repo: GhostRepo,
  indexFile: string,
  args: readonly string[],
  options: { input?: string; allowFailure?: boolean } = {}
): Promise<string> {
  const result = await runGit(args, {
    cwd: repo.workTree,
    env: { GIT_DIR: repo.gitDir, GIT_WORK_TREE: repo.workTree, GIT_INDEX_FILE: indexFile },
    // A snapshot sits in front of the command: a pathological tree gives up
    // (reported as not undoable) instead of stalling the shell.
    learn: gitDeadline(`ghost-${args[0]}`, GHOST_COMMAND_TIMEOUT_MS, GHOST_COMMAND_CEILING_MS),
    ...(options.input !== undefined ? { input: options.input } : {})
  });
  if (result.code !== 0 && !options.allowFailure) {
    throw new Error(`git ${args[0]} failed: ${result.stderr.trim().slice(0, 300)}`);
  }
  return result.stdout;
}

/** Pathspec limiting a private command to the workspace. */
export function scopePathspec(repo: GhostRepo): string {
  return repo.scope || ".";
}
