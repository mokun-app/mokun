import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { lstat, readFile, readlink, rm } from "node:fs/promises";
import { isEscapingRelative } from "@mokun/core";

import { validateHunkBody } from "./workspace-git-hunk.js";
import { gitDeadline } from "../platform/learned-exec.js";
import { hostGitLearned, spawnHostGit } from "../workspace/host-git.js";
import {
  noteSuppressedError,
  unknownErrorCode,
  unknownErrorMessage
} from "../utils/unknown-error.js";
import { asScalarString } from "../utils/unknown-record.js";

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

export type WorkspaceDiffLine = {
  raw: string;
  kind: "added" | "removed" | "context" | "metadata";
};

export type WorkspaceDiffHunk = {
  id: string;
  header: string;
  lines: WorkspaceDiffLine[];
};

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
function parseNumstat(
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

function parsePatch(patch: string): {
  hunks: WorkspaceDiffHunk[];
  insertions: number;
  deletions: number;
} {
  const hunks: WorkspaceDiffHunk[] = [];
  let currentHeader: string | null = null;
  let currentLines: WorkspaceDiffLine[] = [];
  let insertions = 0;
  let deletions = 0;
  let hunkIndex = 0;

  const flush = () => {
    if (!currentHeader) return;
    hunks.push({
      id: `hunk-${hunkIndex}`,
      header: currentHeader,
      lines: currentLines
    });
    hunkIndex += 1;
    currentHeader = null;
    currentLines = [];
  };

  for (const raw of patch.split("\n")) {
    if (raw.startsWith("@@")) {
      flush();
      currentHeader = raw;
      continue;
    }
    if (!currentHeader) continue;
    if (raw.startsWith("+") && !raw.startsWith("+++")) {
      insertions += 1;
      currentLines.push({ raw, kind: "added" });
    } else if (raw.startsWith("-") && !raw.startsWith("---")) {
      deletions += 1;
      currentLines.push({ raw, kind: "removed" });
    } else if (raw.startsWith("\\")) {
      currentLines.push({ raw, kind: "metadata" });
    } else {
      currentLines.push({ raw, kind: "context" });
    }
  }
  flush();
  return { hunks, insertions, deletions };
}

/**
 * git's binary test: a NUL byte in the first 8000 bytes.
 * @provenance external
 */
const BINARY_SNIFF_BYTES = 8000;

/**
 * Largest untracked file shown line by line; the same buffer a tracked file's `git diff` gets.
 * @provenance cap
 */
const UNTRACKED_PATCH_MAX_BYTES = 2 * 1024 * 1024;

/**
 * The patch `git diff --no-index /dev/null <file>` prints for an untracked
 * file, read in-process. An untracked dependency tree (`node_modules` without
 * a `.gitignore`) holds thousands of files; a git process for each held the
 * runtime's main thread in `spawn` (synchronous on Windows) for minutes and
 * starved every other request, chat submits included.
 */
export async function untrackedPatch(workspaceRoot: string, relPath: string): Promise<string> {
  const absolutePath = path.join(workspaceRoot, relPath);
  const info = await lstat(absolutePath).catch((error: unknown) => {
    noteSuppressedError("workspace-git-inspector.untrackedPatch", error, "probe");
    return null;
  });
  if (!info) return "";
  const mode = info.isSymbolicLink()
    ? "120000"
    : process.platform !== "win32" && (info.mode & 0o111) !== 0
      ? "100755"
      : "100644";
  const head = `diff --git a/${relPath} b/${relPath}\nnew file mode ${mode}\n`;
  const files = `--- a/${relPath}\n+++ b/${relPath}\n`;
  if (!info.isSymbolicLink() && !info.isFile()) return head;
  if (info.size > UNTRACKED_PATCH_MAX_BYTES) return head + files;
  const content = info.isSymbolicLink()
    ? Buffer.from(await readlink(absolutePath))
    : await readFile(absolutePath);
  if (content.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
    return `${head}Binary files /dev/null and b/${relPath} differ\n`;
  }
  if (content.length === 0) return head;
  const text = content.toString("utf8");
  const endsWithNewline = text.endsWith("\n");
  const lines = (endsWithNewline ? text.slice(0, -1) : text).split("\n");
  const range = lines.length === 1 ? "1" : `1,${lines.length}`;
  return (
    `${head}${files}@@ -0,0 +${range} @@\n` +
    lines.map((line) => `+${line}\n`).join("") +
    (endsWithNewline ? "" : "\\ No newline at end of file\n")
  );
}

async function patchFor(
  status: { status: string; path: string },
  workspaceRoot: string
): Promise<string> {
  if (status.status.trim() === "??") return untrackedPatch(workspaceRoot, status.path);
  return git(workspaceRoot, ["diff", "--color=never", "HEAD", "--", status.path]);
}

/**
 * Concurrent `git diff` spawns per poll; 50 changed files would otherwise run one after another.
 * @provenance design
 */
const PATCH_CONCURRENCY = 6;

/** `fn` over `items` with at most `limit` in flight; results keep the order of `items`. */
async function mapBounded<T, R>(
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
  stats: Record<string, { insertions: number; deletions: number }>
): Promise<WorkspaceDiffFile> {
  const patch = await patchFor(status, workspaceRoot);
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
async function isInsideWorkTree(folder: string): Promise<boolean> {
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
    const [statusText, numstatText, prefixText] = await Promise.all([
      git(workspaceRoot, ["status", "--short", "-z", "-uall"]),
      git(workspaceRoot, ["diff", "--numstat", "-z", "HEAD", "--"]),
      git(workspaceRoot, ["rev-parse", "--show-prefix"])
    ]);
    const prefix = prefixText.trim();
    const entries = parseGitStatus(statusText, prefix);
    const revision = await changesRevision(workspaceRoot, statusText, numstatText, entries);
    if (ifRevisionNot === revision) return { success: true, repo: true, unchanged: true, revision };
    const stats = parseNumstat(numstatText, prefix);
    const files = await mapBounded(entries, PATCH_CONCURRENCY, (entry) =>
      diffFileFor(entry, workspaceRoot, stats)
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

type DiscardResult = { success: boolean; error?: string };

/** The inspector's git actions as the IPC server's deps carry them (`ifRevisionNot`: the caller's last `revision`). */
export interface WorkspaceGitInspectorDeps {
  loadWorkspaceGitChanges?: (ifRevisionNot?: string) => Promise<WorkspaceGitChanges>;
  discardWorkspaceGitFile?: (filePath: string, isUntracked: boolean) => Promise<DiscardResult>;
  discardWorkspaceGitHunk?: (filePath: string, patchBody: string) => Promise<DiscardResult>;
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
    const patch = `diff --git a/${resolved.rel} b/${resolved.rel}\n--- a/${resolved.rel}\n+++ b/${resolved.rel}\n${patchBody}`;
    await new Promise<void>((resolve, reject) => {
      const child = spawnHostGit(["apply", "-R", "--recount", "--whitespace=nowarn"], {
        cwd: workspaceRoot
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
      child.stdin.write(patch);
      child.stdin.end();
    });
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: unknownErrorMessage(error, "Failed to discard hunk")
    };
  }
}
