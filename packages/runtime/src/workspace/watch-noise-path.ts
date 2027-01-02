/**
 * Workspace watch-noise plane.
 *
 * A recursive watch costs a kernel handle (or event traffic) per directory
 * entry, so the directories nobody edits by hand must never be watched. Two
 * sources say which: a fixed list of directory names (the fallback for folders
 * that are not a git repository) and the workspace's own `.gitignore` rules,
 * read as a set of ignored directories. Every watcher judges paths with this
 * plane — never with glob strings (chokidar v4+ ignores them).
 */

import path from "node:path";

import { gitDeadline } from "../platform/learned-exec.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { hostGitLearned } from "./host-git.js";
import { DEFAULT_SCAN_IGNORED_DIRS } from "./workspace-scan-utils.js";
import { trimTrailing } from "../utils/char-trim.js";

/**
 * Directory basenames that must never be recursively watched.
 * Keep in sync with the spirit of project-knowledge IGNORED_DIRECTORIES —
 * watchers care about traversal cost / FD pressure, not indexability.
 */
export const WATCH_NOISE_DIRECTORY_NAMES = new Set([
  ...DEFAULT_SCAN_IGNORED_DIRS,
  ".hg",
  ".svn",
  ".codegraph",
  ".next",
  ".nuxt",
  ".turbo",
  ".vercel",
  "DerivedData",
  ".build",
  "__pycache__",
  ".venv",
  "venv",
  ".tox",
  ".cache",
  ".parcel-cache",
  ".yarn",
  ".pnpm-store"
]);

/**
 * Root-relative POSIX paths (no trailing slash) of directories the workspace
 * ignores; everything under one is noise.
 */
export type IgnoredDirectories = ReadonlySet<string>;

/**
 * True when `filePath` is inside (or is) a noise directory: one with a noise
 * name, or one of `ignoredDirectories`.
 *
 * With `watchRoot`, only the part of the path BELOW the root is judged: a
 * watcher rooted inside a noise-named folder (`<ws>/.mokun/skills`, a project
 * under `~/build/`) must still see its own files — chokidar hands the callback
 * absolute paths, so an ancestor segment would otherwise ignore the whole
 * tree. Paths outside the root are judged whole. Without a root the whole
 * path is judged (relative paths, legacy callers). `ignoredDirectories` names
 * are relative to the root, so they apply to paths below it and to relative
 * paths only.
 */
export function isWatchNoisePath(
  filePath: string,
  watchRoot?: string,
  ignoredDirectories?: IgnoredDirectories
): boolean {
  if (!filePath) return false;
  let judged = filePath;
  let rootRelative = !path.isAbsolute(filePath);
  if (watchRoot && path.isAbsolute(filePath)) {
    const rel = path.relative(path.resolve(watchRoot), filePath);
    if (!rel) return false;
    const outside = rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
    if (!outside) {
      judged = rel;
      rootRelative = true;
    }
  }
  const normalized = path.normalize(judged);
  // Split on both separators so Windows-style segments still match on macOS tests.
  const segments = normalized.split(/[/\\]+/).filter((s) => s.length > 0 && s !== ".");
  if (segments.some((segment) => WATCH_NOISE_DIRECTORY_NAMES.has(segment))) return true;
  if (!rootRelative || !ignoredDirectories || ignoredDirectories.size === 0) return false;
  let prefix = "";
  for (const segment of segments) {
    prefix = prefix ? `${prefix}/${segment}` : segment;
    if (ignoredDirectories.has(prefix)) return true;
  }
  return false;
}

export interface GitIgnoredEntries {
  directories: IgnoredDirectories;
  files: ReadonlySet<string>;
}

export type IgnoredDirectoryLoader = (root: string) => Promise<IgnoredDirectories>;

/**
 * `--directory` also lists a directory that merely contains nothing but
 * ignored entries (`pkg/` beside `pkg/target/`), and files later added there
 * would count as noise. Such a collapsed parent always has its children listed
 * after it, while a directory an ignore rule matches is never entered — so only
 * the entries with no listed descendant are rule-ignored directories.
 */
function ignoredEntriesOf(entries: string[]): GitIgnoredEntries {
  const sorted = entries.filter((entry) => entry && entry !== "./").sort();
  const directories = new Set<string>();
  const files = new Set<string>();
  sorted.forEach((entry, index) => {
    if (!entry.endsWith("/")) files.add(entry);
    else if (!sorted[index + 1]?.startsWith(entry)) directories.add(trimTrailing(entry, "/"));
  });
  return { directories, files };
}

/** What git ignores below `root`, relative to it; nothing outside a repository or when git fails. */
export async function loadGitIgnoredEntries(root: string): Promise<GitIgnoredEntries> {
  try {
    const { stdout } = await hostGitLearned(
      ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"],
      { cwd: root, maxBuffer: 64 * 1024 * 1024 },
      gitDeadline("ls-files-ignored", 5_000)
    );
    return ignoredEntriesOf(stdout.split("\0"));
  } catch (error) {
    noteSuppressedError("watch-noise-path.gitignored", error, "probe");
    return { directories: new Set(), files: new Set() };
  }
}

/** Whether git ignores the file `relPath` (forward slashes, relative to the loaded root). */
export function isGitIgnored({ directories, files }: GitIgnoredEntries, relPath: string): boolean {
  if (files.has(relPath)) return true;
  for (let end = relPath.indexOf("/"); end !== -1; end = relPath.indexOf("/", end + 1)) {
    if (directories.has(relPath.slice(0, end))) return true;
  }
  return false;
}

/**
 * Directories git ignores in `root`. Ignored files (`.env`) stay watched so an
 * open editor refreshes; without an answer from git the name list alone decides.
 */
export const loadGitIgnoredDirectories: IgnoredDirectoryLoader = async (root) =>
  (await loadGitIgnoredEntries(root)).directories;

export interface WatchNoiseFilter {
  /** `absolutePath` is judged below the filter's root; see `isWatchNoisePath`. */
  isNoise(absolutePath: string): boolean;
  /** Resolves once the first ignored-directory load has finished (names alone until then). */
  readonly loaded: Promise<void>;
  /** Loads again (a `.gitignore` changed); calls during a load collapse into one more load. */
  reload(): Promise<void>;
}

export function createWatchNoiseFilter(
  root: string,
  load: IgnoredDirectoryLoader = loadGitIgnoredDirectories
): WatchNoiseFilter {
  let ignored: IgnoredDirectories = new Set();
  let running: Promise<void> | null = null;
  let again = false;
  const run = async (): Promise<void> => {
    do {
      again = false;
      try {
        ignored = await load(root);
      } catch (error) {
        noteSuppressedError("watch-noise-path.load", error, "probe");
      }
    } while (again);
  };
  const reload = (): Promise<void> => {
    if (running) {
      again = true;
      return running;
    }
    running = run().finally(() => {
      running = null;
    });
    return running;
  };
  return {
    isNoise: (absolutePath) => isWatchNoisePath(absolutePath, root, ignored),
    loaded: reload(),
    reload
  };
}

/** For a watch root that is a single file: nothing below it to judge. */
export const NO_WATCH_NOISE: WatchNoiseFilter = {
  isNoise: () => false,
  loaded: Promise.resolve(),
  reload: () => Promise.resolve()
};
