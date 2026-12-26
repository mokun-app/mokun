/**
 * Cache occupancy + spec-markdown scans across submits.
 *
 * Invalidates when the workspace's top-level entry set or git HEAD changes —
 * not on every user message. Scan functions live in
 * `greenfield-task-detection.ts`; this module owns only the key + store.
 *
 * The key is built from direct-child mtime stamps instead of the root
 * directory's own mtime, and harness-owned directories are excluded from the
 * stamp set: the submit bootstrap itself writes `.mokun/` (project map,
 * contract map, workplan) AFTER the scan, so a naive root mtime flipped on
 * every cold submit and the warm path paid a full rescan forever. Harness
 * state is metadata ABOUT the tree, not the tree — the occupancy scan ignores
 * dot-dirs anyway, so its presence cannot change the snapshot. Child stamps
 * remain a strict superset of the old root-mtime signal: adding, removing, or
 * replacing any non-harness top-level entry still invalidates. One level
 * deeper, the mtimes of the sub-directories of each scanned top-level directory
 * join the key: a file added inside an existing `src/app/` changes `src/app`'s
 * stamp but no top-level one, and `empty` / `sparse` would otherwise outlive it.
 */

import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { gitDeadline } from "../platform/learned-exec.js";
import type { WorkspaceOccupancy } from "./task-harness/task-harness-types.js";
import { HARNESS_OWNED_DIRECTORIES } from "../workspace/harness-owned-paths.js";
import { hostGitLearned } from "../workspace/host-git.js";
import { DEFAULT_SCAN_IGNORED_DIRS } from "../workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface WorkspaceScanSnapshot {
  occupancy: WorkspaceOccupancy;
  specMarkdownPaths: string[];
  /** Capped code-file sample from the occupancy walk — repo-map eligibility without rescan. */
  codeFileSampleCount: number;
}

interface CacheEntry extends WorkspaceScanSnapshot {
  key: string;
}

const CACHE = new Map<string, CacheEntry>();
const MAX_ENTRIES = 64; // @provenance cap

/** @provenance cap — sub-directories stamped per top-level directory; bounds the stat cost of the key read at every submit. */
const NESTED_STAMP_CAP = 256;

/** `name:mtime` stamps of the sub-directories of a scanned top-level directory. */
async function readNestedStamps(dir: string, prefix: string): Promise<string[]> {
  let children;
  try {
    children = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("workspace-scan-cache.readNestedStamps", error, "probe");
    return [];
  }
  const stamps: string[] = [];
  for (const child of children.sort((a, b) => a.name.localeCompare(b.name))) {
    if (stamps.length >= NESTED_STAMP_CAP) break;
    if (!child.isDirectory() || child.name.startsWith(".")) continue;
    if (DEFAULT_SCAN_IGNORED_DIRS.has(child.name)) continue;
    try {
      const s = await stat(path.join(dir, child.name));
      stamps.push(`${prefix}/${child.name}:${s.mtimeMs}`);
    } catch (error) {
      noteSuppressedError("workspace-scan-cache.readNestedStamps", error, "probe");
    }
  }
  return stamps;
}

/** `name:mtime` stamps of top-level entries, harness-owned ones excluded. */
async function readTopLevelStamps(workspaceRoot: string): Promise<string> {
  let entries;
  try {
    entries = await readdir(workspaceRoot, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("workspace-scan-cache.readTopLevelStamps", error, "probe");
    return "";
  }
  const owned = HARNESS_OWNED_DIRECTORIES as readonly string[];
  const stamps: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (owned.includes(entry.name)) continue;
    try {
      const s = await stat(path.join(workspaceRoot, entry.name));
      stamps.push(`${entry.name}:${s.mtimeMs}`);
      if (
        s.isDirectory() &&
        !entry.name.startsWith(".") &&
        !DEFAULT_SCAN_IGNORED_DIRS.has(entry.name)
      ) {
        stamps.push(...(await readNestedStamps(path.join(workspaceRoot, entry.name), entry.name)));
      }
    } catch (error) {
      // raced delete — omitting it keeps the stamp set consistent
      noteSuppressedError("workspace-scan-cache.readTopLevelStamps", error, "probe");
    }
  }
  return stamps.join("|");
}

export async function resolveWorkspaceScanCacheKey(workspaceRoot: string): Promise<string> {
  const [stamps, head] = await Promise.all([
    readTopLevelStamps(workspaceRoot),
    readGitHead(workspaceRoot)
  ]);
  return `${workspaceRoot}\0${stamps}\0${head ?? ""}`;
}

async function readGitHead(workspaceRoot: string): Promise<string | undefined> {
  try {
    const { stdout } = await hostGitLearned(
      ["rev-parse", "HEAD"],
      { cwd: workspaceRoot, maxBuffer: 128 },
      // Cap: the cache key is read at every submit.
      gitDeadline("rev-parse", 2_000, 10_000)
    );
    const trimmed = stdout.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  } catch (error) {
    noteSuppressedError("workspace-scan-cache.readGitHead", error, "probe");
    return undefined;
  }
}

export function readWorkspaceScanCache(key: string): WorkspaceScanSnapshot | undefined {
  const hit = CACHE.get(key);
  if (!hit) return undefined;
  return {
    occupancy: hit.occupancy,
    specMarkdownPaths: hit.specMarkdownPaths,
    codeFileSampleCount: hit.codeFileSampleCount ?? 0
  };
}

export function writeWorkspaceScanCache(key: string, snapshot: WorkspaceScanSnapshot): void {
  CACHE.set(key, { key, ...snapshot });
  if (CACHE.size > MAX_ENTRIES) {
    const oldest = CACHE.keys().next().value;
    if (oldest) CACHE.delete(oldest);
  }
}
