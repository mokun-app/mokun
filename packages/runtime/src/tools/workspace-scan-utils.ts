import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

import { gitDeadline } from "../platform/learned-exec.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { hostGitLearned } from "./host-git.js";
import { validateSandbox } from "./workspace-write/guards.js";

export const DEFAULT_SCAN_IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  ".mokun",
  "dist",
  "build",
  "coverage"
]);

export const JS_TS_CODE_FILE_RE = /\.(?:[cm]?[jt]sx?|svelte|vue)$/i;
export const TS_JS_FILE_RE = /\.(?:[cm]?[jt]sx?)$/i;
export const BROAD_CODE_FILE_RE = /\.(?:[cm]?[jt]sx?|py|rs|go|swift|rb|php|java|kt|cs)$/i;

/**
 * Test files by path shape alone: `*.test.*`, `*.spec.*`, `*_test.go|py`,
 * `test_*.py`, and anything under `__tests__/`, `test/`, `tests/` or `spec/`.
 */
const TEST_FILE_RE =
  /(?:^|\/)(?:__tests__|tests?|spec)\/|\.(?:test|spec)\.[^/.]+$|_test\.(?:go|py)$|(?:^|\/)test_[^/]*\.py$/i;

export function isTestFilePath(relPath: string): boolean {
  return TEST_FILE_RE.test(relPath);
}

/** Matches CodeGraph-indexed source extensions (see cli codegraph-manager SOURCE_EXTS). */
export const REPO_CONTEXT_MAP_FILE_RE =
  /\.(?:[cm]?[jt]sx?|mjs|cjs|svelte|vue|astro|py|go|rs|java|c|h|cpp|hpp|cc|cxx|cs|php|rb|swift|kt|kts|dart)$/i;

/**
 * Larger files are reported as not scanned instead of being read into memory.
 * @provenance cap
 */
export const MAX_SCANNED_FILE_BYTES = 2 * 1024 * 1024;

/**
 * Output cap for the file listing of one work tree.
 * @provenance cap
 */
const GIT_LISTING_MAX_BYTES = 64 * 1024 * 1024;

export interface GitChangedFilesOptions {
  maxBuffer?: number;
  /** Leave out files git does not track yet (default: they count as changed). */
  trackedOnly?: boolean;
}

export interface FindWorkspaceFilesOptions {
  workspaceRoot: string;
  limit: number;
  filePattern: RegExp;
  /** Extra path-level admission, applied after `filePattern` and before the limit. */
  accept?: (relPath: string) => boolean;
  ignoredDirs?: Set<string>;
  /** Deepest folder level listed (0 = root files only); shallow files come first, so the limit keeps an overview. */
  maxDepth?: number;
}

/** Normalize paths to forward slashes for stable comparisons. */
export function normalizeRelPath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

/** A workspace-relative path in the form every ledger and guard keys on: forward slashes, no surrounding blanks, no leading `./`. */
export function normalizeWorkspaceRelPath(filePath: string): string {
  return normalizeRelPath(filePath).trim().replace(/^\.\//, "");
}

/**
 * A workspace-relative path read from a file the repository ships (a symbol or
 * code-graph index) in normalized form, or null when it is empty, absolute,
 * carries a NUL, a drive letter or a `..` segment. Such a key never reaches
 * ranking or a file read.
 */
export function admitIndexedRelPath(raw: string): string | null {
  if (typeof raw !== "string" || raw.includes("\0")) return null;
  const slashed = normalizeRelPath(raw);
  if (slashed.startsWith("/") || /^[A-Za-z]:/.test(slashed)) return null;
  const parts = slashed.split("/").filter((part) => part && part !== ".");
  if (parts.length === 0 || parts.includes("..")) return null;
  return parts.join("/");
}

/**
 * `rel` as an absolute path when it stays inside the workspace by canonical
 * identity (symlinks and case aliases resolved); null for a path that leaves it.
 */
export function workspaceScanPath(workspaceRoot: string, rel: string): string | null {
  try {
    return validateSandbox(workspaceRoot, rel);
  } catch (error) {
    noteSuppressedError("workspace-scan-utils.containment", error, "probe");
    return null;
  }
}

/** The text of a file inside the size cap; null when it is missing, not a file or too large. */
export async function readScannableText(abs: string): Promise<string | null> {
  try {
    const info = await stat(abs);
    return info.isFile() && info.size <= MAX_SCANNED_FILE_BYTES
      ? await readFile(abs, "utf8")
      : null;
  } catch (error) {
    noteSuppressedError("workspace-scan-utils.readText", error, "probe");
    return null;
  }
}

/** Git changed paths (staged, unstaged and, unless `trackedOnly`, untracked), relative to workspace root. Fails open to []. */
export async function gitChangedFiles(
  workspaceRoot: string,
  options: GitChangedFilesOptions = {}
): Promise<string[]> {
  const maxBuffer = options.maxBuffer ?? 2 * 1024 * 1024;
  const learn = gitDeadline("changed-files", 5_000);
  const runs = await Promise.all(
    [
      ["diff", "--name-only", "--relative", "-z"],
      ["diff", "--cached", "--name-only", "--relative", "-z"],
      ...(options.trackedOnly ? [] : [["ls-files", "--others", "--exclude-standard", "-z"]])
    ].map(async (args) => {
      try {
        return (await hostGitLearned(args, { cwd: workspaceRoot, maxBuffer }, learn)).stdout;
      } catch (error) {
        noteSuppressedError("workspace-scan-utils.gitChangedFiles", error, "best-effort");
        return "";
      }
    })
  );
  return [...new Set(runs.flatMap((stdout) => stdout.split("\0").filter(Boolean)))];
}

/**
 * Files git considers part of the project (tracked plus untracked-not-ignored),
 * shallow paths first; null when the root is not a git work tree or git is
 * unavailable. Ignored trees and nested repositories never appear: git lists a
 * nested repository as one directory entry, which is dropped here.
 */
async function gitVisibleFiles(workspaceRoot: string): Promise<string[] | null> {
  try {
    const { stdout } = await hostGitLearned(
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: workspaceRoot, maxBuffer: GIT_LISTING_MAX_BYTES },
      gitDeadline("ls-files", 10_000)
    );
    const files = stdout.split("\0").filter((rel) => rel && !rel.endsWith("/"));
    const depth = (rel: string): number => rel.split("/").length;
    return files.sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  } catch (error) {
    noteSuppressedError("workspace-scan-utils.gitVisibleFiles", error, "probe");
    return null;
  }
}

/**
 * Bounded file discovery under workspaceRoot: the git-visible file set when the
 * root is a work tree (honors `.gitignore`, skips nested repositories), else a
 * breadth-first walk that never enters a directory holding its own `.git`.
 */
export async function findWorkspaceFiles(options: FindWorkspaceFilesOptions): Promise<string[]> {
  const {
    workspaceRoot,
    limit,
    filePattern,
    accept,
    ignoredDirs = DEFAULT_SCAN_IGNORED_DIRS,
    maxDepth = Number.POSITIVE_INFINITY
  } = options;
  const admitted = (rel: string): boolean =>
    filePattern.test(path.posix.basename(rel)) && (accept?.(rel) ?? true);

  const visible = await gitVisibleFiles(workspaceRoot);
  if (visible) {
    const files: string[] = [];
    for (const raw of visible) {
      const rel = normalizeRelPath(raw);
      const segments = rel.split("/");
      const hidden = segments.some((segment) => segment.startsWith("."));
      if (hidden || segments.slice(0, -1).some((dir) => ignoredDirs.has(dir))) continue;
      if (segments.length - 1 > maxDepth || !admitted(rel)) continue;
      files.push(rel);
      // A depth bound lists shallow files first, so it must see every candidate.
      if (!Number.isFinite(maxDepth) && files.length >= limit) break;
    }
    if (!Number.isFinite(maxDepth)) return files;
    const depthOf = (rel: string): number => rel.split("/").length;
    return files.sort((a, b) => depthOf(a) - depthOf(b)).slice(0, limit);
  }

  const files: string[] = [];
  const queue: Array<{ abs: string; rel: string; depth: number }> = [
    { abs: workspaceRoot, rel: "", depth: 0 }
  ];

  while (queue.length > 0 && files.length < limit) {
    const current = queue.shift()!;
    let entries;
    try {
      entries = await readdir(current.abs, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("workspace-scan-utils.findWorkspaceFiles", error, "probe");
      continue;
    }
    if (current.rel && entries.some((entry) => entry.name === ".git")) continue;

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".")) continue;
      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name;
      const abs = path.join(current.abs, entry.name);
      if (entry.isDirectory()) {
        if (!ignoredDirs.has(entry.name) && current.depth < maxDepth) {
          queue.push({ abs, rel, depth: current.depth + 1 });
        }
        continue;
      }
      if (entry.isSymbolicLink() && !workspaceScanPath(workspaceRoot, abs)) continue;
      if (admitted(rel)) {
        files.push(normalizeRelPath(rel));
      }
      if (files.length >= limit) break;
    }
  }

  return files;
}

export async function resolveCandidateScanPaths(options: {
  workspaceRoot: string;
  requestedPaths?: string[];
  filePattern: RegExp;
  maxFiles: number;
  fallbackLimit?: number;
}): Promise<string[]> {
  const { workspaceRoot, requestedPaths, filePattern, maxFiles } = options;
  const fallbackLimit = options.fallbackLimit ?? Math.min(maxFiles, 80);
  const gitPaths =
    requestedPaths && requestedPaths.length > 0
      ? requestedPaths
      : await gitChangedFiles(workspaceRoot);
  const candidatePaths =
    gitPaths.length > 0
      ? gitPaths
      : await findWorkspaceFiles({
          workspaceRoot,
          limit: fallbackLimit,
          filePattern
        });

  return [
    ...new Set(
      candidatePaths
        .map((p) => normalizeRelPath(p))
        .filter((p) => filePattern.test(p) && workspaceScanPath(workspaceRoot, p))
    )
  ].slice(0, maxFiles);
}
