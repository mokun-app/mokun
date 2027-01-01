import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { lstat, rm } from "node:fs/promises";
import { isEscapingRelative } from "@mokun/core";

import { validateHunkBody } from "./workspace-git-hunk.js";
import { parsePatch, untrackedPatch, type WorkspaceDiffHunk } from "./workspace-git-patch.js";
import { gitDeadline } from "../platform/learned-exec.js";
import { hostGitLearned, spawnHostGit } from "../workspace/host-git.js";
import {
  noteSuppressedError,
  unknownErrorCode,
  unknownErrorMessage
} from "../utils/unknown-error.js";
import { asScalarString } from "../utils/unknown-record.js";
import { childInput } from "../utils/child-input.js";

/**
 * `abs` with symlinks followed as far as it exists: the nearest existing
 * ancestor is resolved and the missing tail re-appended, so a path that does
 * not exist yet is judged by where its parent really lives. Any other
 * filesystem error is returned as null.
 */
function realPathOfNearestAncestor(abs: string): string | null {
  const tail: string[] = [];
  let cursor = abs;
  for (;;) {
    try {
      return path.join(fs.realpathSync(cursor), ...tail.reverse());
    } catch (error) {
      const parent = path.dirname(cursor);
      if (unknownErrorCode(error) !== "ENOENT" || parent === cursor) {
        noteSuppressedError("workspace-git-inspector.realpath", error, "probe");
        return null;
      }
      tail.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

/** True when `abs` lands inside the workspace once symlinks are followed; fails closed. */
export function isRealPathInsideWorkspace(workspaceRoot: string, abs: string): boolean {
  const realRoot = realPathOfNearestAncestor(workspaceRoot);
  const real = realPathOfNearestAncestor(abs);
  if (realRoot === null || real === null) return false;
  return real === realRoot || real.startsWith(realRoot + path.sep);
}

export function resolveContainedWorkspacePath(
  workspaceRoot: string,
  filePath: string
): { rel: string; abs: string } | { error: string } {
  const abs = path.resolve(workspaceRoot, filePath);
  const rel = path.relative(workspaceRoot, abs);
  if (isEscapingRelative(rel) || !isRealPathInsideWorkspace(workspaceRoot, abs)) {
    return { error: `Path escapes workspace root: ${filePath}` };
  }
  return { rel: rel.replace(/\\/g, "/"), abs };
}

export type WorkspaceDiffFile = {
  id: string;
  path: string;
  status: string;
  patch: string;
  hunks: WorkspaceDiffHunk[];
  insertions: number;
  deletions: number;
  isUntracked: boolean;
};

async function git(workspaceRoot: string, args: string[]): Promise<string> {
  // `args[0]` is a literal git verb at every call site.
  const { stdout } = await hostGitLearned(
    args,
    { cwd: workspaceRoot, maxBuffer: 4 * 1024 * 1024 },
    gitDeadline(args[0] ?? "git", 30_000)
  );
  return stdout;
}

/** `p` (relative to the repository top) as seen from the workspace folder (`prefix` ends in `/`). */
function fromWorkspace(prefix: string, p: string): string {
  return prefix ? path.posix.relative(prefix, p) : p;
}

/**
 * `git status --short -z` entries: `XY path`, with a rename or copy followed by
 * the path it came from. NUL framing keeps spaces and non-ASCII names verbatim.
 */
function parseGitStatus(text: string, prefix: string): { status: string; path: string }[] {
  const entries: { status: string; path: string }[] = [];
  const tokens = text.split("\0");
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i] ?? "";
    if (token.length < 4) continue;
    const status = token.slice(0, 2);
    if (/[RC]/.test(status)) i += 1;
    entries.push({ status, path: fromWorkspace(prefix, token.slice(3)) });
  }
  return entries;
}

/** `git diff --numstat -z`: `ins\tdel\tpath`, or `ins\tdel\t` then the old and new path as two more tokens. */
export function parseNumstat(
  text: string,
  prefix: string
): Record<string, { insertions: number; deletions: number }> {
  const result: Record<string, { insertions: number; deletions: number }> = {};
  const tokens = text.split("\0");
  for (let i = 0; i < tokens.length; i += 1) {
    const parts = (tokens[i] ?? "").split("\t");
    if (parts.length < 3) continue;
    let file = parts.slice(2).join("\t");
    if (file === "") {
      file = tokens[i + 2] ?? "";
      i += 2;
    }
    result[fromWorkspace(prefix, file)] = {
      insertions: Number.parseInt(parts[0] ?? "0", 10) || 0,
      deletions: Number.parseInt(parts[1] ?? "0", 10) || 0
    };
  }
  return result;
}

/** What changes are compared with: the last commit, or the empty tree before there is one. */
export async function diffBase(workspaceRoot: string): Promise<string> {
  try {
    await git(workspaceRoot, ["rev-parse", "--verify", "--quiet", "HEAD"]);
    return "HEAD";
  } catch {
    return (await git(workspaceRoot, ["hash-object", "-t", "tree", "/dev/null"])).trim();
  }
}

export async function patchFor(
  status: { status: string; path: string },
  workspaceRoot: string,
  base: string
): Promise<string> {
  if (status.status.trim() === "??") return untrackedPatch(workspaceRoot, status.path);
  return git(workspaceRoot, ["diff", "--color=never", base, "--", status.path]);
}

/**
 * Concurrent `git diff` spawns per poll; 50 changed files would otherwise run one after another.
 * @provenance design
 */
const PATCH_CONCURRENCY = 6;

/** `fn` over `items` with at most `limit` in flight; results keep the order of `items`. */
export async function mapBounded<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function fileStamp(workspaceRoot: string, filePath: string): Promise<string> {
  try {
    const info = await lstat(path.join(workspaceRoot, filePath));
    return `${info.size}:${info.mtimeMs}`;
  } catch (error) {
    noteSuppressedError("workspace-git-inspector.stamp", error, "probe");
    return "missing";
  }
}

/**
 * Fingerprint of the working-tree changes, cheaper than any patch: status and
 * numstat plus size/mtime of each changed file, because an in-place edit keeps
 * both git outputs identical.
 */
async function changesRevision(
  workspaceRoot: string,
  statusText: string,
  numstatText: string,
  entries: readonly { path: string }[]
): Promise<string> {
  const stamps = await mapBounded(entries, 16, (entry) => fileStamp(workspaceRoot, entry.path));
  return createHash("sha256")
    .update([statusText, numstatText, ...stamps].join("\0"))
    .digest("hex");
}

async function diffFileFor(
  status: { status: string; path: string },
  workspaceRoot: string,
  stats: Record<string, { insertions: number; deletions: number }>,
  base: string
): Promise<WorkspaceDiffFile> {
  const patch = await patchFor(status, workspaceRoot, base);
  const parsed = parsePatch(patch);
  const stat = stats[status.path] ?? { insertions: parsed.insertions, deletions: parsed.deletions };
  return {
    id: status.path,
    path: status.path,
    status: status.status,
    patch,
    hunks: parsed.hunks,
    insertions: stat.insertions,
    deletions: stat.deletions,
    isUntracked: status.status.trim() === "??"
  };
}

export type WorkspaceGitChanges =
  | { success: true; repo: true; files: WorkspaceDiffFile[]; revision: string }
  | { success: true; repo: true; unchanged: true; revision: string }
  | { success: true; repo: false; files: []; revision: "" }
  | { success: false; error: string };

/** False only for git's "not a git repository"; any other failure propagates as an error. */
export async function isInsideWorkTree(folder: string): Promise<boolean> {
  try {
    return (await git(folder, ["rev-parse", "--is-inside-work-tree"])).trim() === "true";
  } catch (error) {
    const stderr = (error as { stderr?: unknown }).stderr;
    const stderrText = Buffer.isBuffer(stderr) ? stderr.toString("utf8") : asScalarString(stderr);
    const text = `${unknownErrorMessage(error, "")} ${stderrText}`;
    if (/not a git repository/i.test(text)) return false;
    throw error;
  }
}

/** The load running per workspace: a poll that arrives while one runs joins it instead of starting another. */
const inFlight = new Map<
  string,
  { ifRevisionNot: string | undefined; answer: Promise<WorkspaceGitChanges> }
>();

/**
 * Working-tree changes with one patch per file. `ifRevisionNot` is the
 * `revision` of the caller's last full answer: when nothing moved since, the
 * answer is `{ unchanged: true }` and no per-file diff runs.
 */
export function loadWorkspaceGitChanges(
  workspaceRoot: string,
  ifRevisionNot?: string
): Promise<WorkspaceGitChanges> {
  const running = inFlight.get(workspaceRoot);
  if (running && running.ifRevisionNot === ifRevisionNot) return running.answer;
  const answer = loadChanges(workspaceRoot, ifRevisionNot).finally(() => {
    if (inFlight.get(workspaceRoot)?.answer === answer) inFlight.delete(workspaceRoot);
  });
  inFlight.set(workspaceRoot, { ifRevisionNot, answer });
  return answer;
}

async function loadChanges(
  workspaceRoot: string,
  ifRevisionNot: string | undefined
): Promise<WorkspaceGitChanges> {
  try {
    if (!(await isInsideWorkTree(workspaceRoot))) {
      return { success: true, repo: false, files: [], revision: "" };
    }
    const base = await diffBase(workspaceRoot);
    // Only the opened folder (`.`), as its commit: files elsewhere in the repository can be neither discarded nor committed from here.
    const [statusText, numstatText, prefixText] = await Promise.all([
      git(workspaceRoot, ["status", "--short", "-z", "-uall", "--", "."]),
      git(workspaceRoot, ["diff", "--numstat", "-z", base, "--", "."]),
      git(workspaceRoot, ["rev-parse", "--show-prefix"])
    ]);
    const prefix = prefixText.trim();
    const entries = parseGitStatus(statusText, prefix);
    const revision = await changesRevision(workspaceRoot, statusText, numstatText, entries);
    if (ifRevisionNot === revision) return { success: true, repo: true, unchanged: true, revision };
    const stats = parseNumstat(numstatText, prefix);
    const files = await mapBounded(entries, PATCH_CONCURRENCY, (entry) =>
      diffFileFor(entry, workspaceRoot, stats, base)
    );
    return { success: true, repo: true, files, revision };
  } catch (error) {
    return {
      success: false,
      error: unknownErrorMessage(error, "Failed to load git changes")
    };
  }
}

/**
 * Why a recursive delete of `target` would be wrong, or null: the workspace
 * itself, `.git`, and a directory that holds tracked files are never "untracked".
 */
async function refuseUntrackedDirectory(
  workspaceRoot: string,
  target: { rel: string; abs: string }
): Promise<string | null> {
  const info = await lstat(target.abs).catch((error: unknown) => {
    noteSuppressedError("workspace-git-inspector.refuseUntrackedDirectory", error, "probe");
    return null;
  });
  if (!info?.isDirectory()) return null;
  if (target.rel === "" || target.rel === ".git" || target.rel.startsWith(".git/")) {
    return `Refusing to discard ${target.rel || "the workspace root"}`;
  }
  const tracked = await git(workspaceRoot, ["ls-files", "-z", "--cached", "--", target.rel]);
  return tracked ? `Directory contains tracked files: ${target.rel}` : null;
}

export async function discardWorkspaceGitFile(
  workspaceRoot: string,
  filePath: string,
  isUntracked: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const resolved = resolveContainedWorkspacePath(workspaceRoot, filePath);
    if ("error" in resolved) {
      return { success: false, error: resolved.error };
    }
    if (isUntracked) {
      const refusal = await refuseUntrackedDirectory(workspaceRoot, resolved);
      if (refusal) return { success: false, error: refusal };
      await rm(resolved.abs, { recursive: true, force: true });
      return { success: true };
    }
    await git(workspaceRoot, [
      "restore",
      "--source=HEAD",
      "--staged",
      "--worktree",
      "--",
      resolved.rel
    ]);
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: unknownErrorMessage(error, "Failed to discard file changes")
    };
  }
}

/** Runs `git apply` over hunks of one file; the file header is written here, never taken from the caller. */
export async function applyPatch(
  workspaceRoot: string,
  patch: { file: string; body: string; args: readonly string[]; env?: Record<string, string> }
): Promise<void> {
  const { file, body, args, env } = patch;
  const text = `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n${body.replace(/\n?$/, "\n")}`;
  await new Promise<void>((resolve, reject) => {
    const child = spawnHostGit(["apply", ...args, "--recount", "--whitespace=nowarn"], {
      cwd: workspaceRoot,
      ...(env ? { env } : {})
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `git apply failed (${code})`));
    });
    childInput(child, "workspace-git-inspector").end(text);
  });
}

export async function discardWorkspaceGitHunk(
  workspaceRoot: string,
  filePath: string,
  patchBody: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const resolved = resolveContainedWorkspacePath(workspaceRoot, filePath);
    if ("error" in resolved) {
      return { success: false, error: resolved.error };
    }
    const invalid = validateHunkBody(patchBody);
    if (invalid) return { success: false, error: invalid };
    await applyPatch(workspaceRoot, { file: resolved.rel, body: patchBody, args: ["-R"] });
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: unknownErrorMessage(error, "Failed to discard hunk")
    };
  }
}
