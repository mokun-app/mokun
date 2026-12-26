/**
 * The `.git` entries of repositories nested below a workspace, found by a
 * bounded walk that re-reads only folders whose mtime moved.
 */
import path from "node:path";
import { DEPENDENCY_TREE_DIRECTORIES } from "./credential-deny.js";
import { lstatSync, readdirSync } from "node:fs";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Directory entries one spawn-time walk for nested repositories reads.
 * @provenance cap
 */
const NESTED_SCAN_MAX_ENTRIES = 50_000;

/**
 * Workspace roots whose discovery is cached at once.
 * @provenance cap
 */
const NESTED_CACHE_MAX_ROOTS = 16;

/**
 * What one folder held when it was read: its mtime, the child folders the walk
 * descends into, whether it has a `.git`, and how many entries it listed.
 * Creating or moving a repository changes the mtime of the folder that
 * receives it, so a spawn re-reads only folders whose mtime moved and reuses
 * the rest: one lstat per folder, no readdir.
 */
interface FolderListing {
  mtimeMs: number;
  children: string[];
  hasGit: boolean;
  count: number;
}

const nestedCache = new Map<string, Map<string, FolderListing>>();

/** Dependency trees are not walked, except `vendor`: vendored checkouts are the nested repositories this walk looks for. */
const NESTED_SCAN_SKIPPED: ReadonlySet<string> = new Set([
  ".git",
  ".mokun",
  "dist",
  "build",
  "coverage",
  ...DEPENDENCY_TREE_DIRECTORIES.filter((name) => name !== "vendor")
]);

function readFolder(dir: string): FolderListing | undefined {
  try {
    const mtimeMs = lstatSync(dir).mtimeMs;
    const listed = readdirSync(dir, { withFileTypes: true });
    return {
      mtimeMs,
      children: listed
        .filter((child) => child.isDirectory() && !NESTED_SCAN_SKIPPED.has(child.name))
        .map((child) => path.join(dir, child.name)),
      hasGit: listed.some((child) => child.name === ".git"),
      count: listed.length
    };
  } catch (error) {
    noteSuppressedError("git-protected-paths.nested", error, "probe");
    return undefined;
  }
}

function noteNestedCap(root: string, what: string): void {
  noteSuppressedError(
    "git-protected-paths.nested-cap",
    new Error(`${what} below ${root}`),
    "best-effort"
  );
}

/**
 * `.git` entries of repositories nested below `root`, breadth first, bounded by the entry budget.
 * `listings` is the previous walk's result: a folder whose mtime is unchanged
 * is not read again, so the cost of a spawn after one file was created is the
 * lstat of every folder plus one readdir.
 */
function nestedGitEntries(
  root: string,
  previous: ReadonlyMap<string, FolderListing> | undefined
): { entries: string[]; listings: Map<string, FolderListing> } {
  const entries: string[] = [];
  const listings = new Map<string, FolderListing>();
  const queue = [root];
  let seen = 0;
  for (let dir = queue.shift(); dir !== undefined; dir = queue.shift()) {
    const old = previous?.get(dir);
    const mtime = old ? lstatSync(dir, { throwIfNoEntry: false })?.mtimeMs : undefined;
    const listing = old && mtime === old.mtimeMs ? old : readFolder(dir);
    if (!listing) continue;
    listings.set(dir, listing);
    seen += listing.count;
    // Folders past the budget stay unscanned and writable: sealing them would
    // make the rest of a large tree read-only with no way out for the user.
    if (seen > NESTED_SCAN_MAX_ENTRIES) {
      noteNestedCap(root, `scan stopped after ${NESTED_SCAN_MAX_ENTRIES} entries`);
      break;
    }
    if (listing.hasGit && dir !== root) {
      entries.push(path.join(dir, ".git"));
    }
    queue.push(...listing.children);
  }
  return { entries, listings };
}

/** Whether `dir` is, holds or sits in a git repository's `.git` entry (nested ones included), bounded. */
export function holdsGitRepository(dir: string): boolean {
  if (
    path.basename(dir) === ".git" ||
    lstatSync(path.join(dir, ".git"), { throwIfNoEntry: false })
  ) {
    return true;
  }
  return nestedGitEntries(dir, undefined).entries.length > 0;
}

export function cachedNestedGitEntries(root: string): string[] {
  const found = nestedGitEntries(root, nestedCache.get(root));
  nestedCache.delete(root);
  nestedCache.set(root, found.listings);
  if (nestedCache.size > NESTED_CACHE_MAX_ROOTS) {
    nestedCache.delete(nestedCache.keys().next().value!);
  }
  return found.entries;
}
