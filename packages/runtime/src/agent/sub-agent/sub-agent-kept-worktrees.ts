/**
 * The sub-agent worktrees that stay on disk for the user to decide about:
 * listing them with their size, and discarding one. Nothing here runs by itself.
 *
 * Listed are worktrees marked kept, and folders with neither an owner record nor
 * a marker: no running sub-agent can be in one, because the owner record is
 * written before its worktree exists. A worktree is named by its folder name,
 * and every path is derived from a searched root, never taken from a caller.
 */

import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { lstat, opendir } from "node:fs/promises";
import path from "node:path";

import { hostGitBuffer } from "../../workspace/host-git.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { removeSubAgentWorktree } from "./sub-agent-worktree.js";
import {
  forgetWorktreeOwner,
  hasOwnerRecord,
  isWorktreeRunning,
  listKeptMarkers,
  readKeptRecord,
  worktreesDir,
  type KeptReason
} from "./sub-agent-worktree-owner.js";

/** The shape of the folder names `createSubAgentWorktree` makes. */
const WORKTREE_NAME_RE = /^subagent-[A-Za-z0-9-]+$/;
/**
 * Entries sized per worktree, at most; past it the size is a lower bound.
 * @provenance cap
 */
const MAX_SIZED_ENTRIES = 50_000;
/**
 * Entries sized over one listing, at most.
 * @provenance cap
 */
const MAX_SIZED_ENTRIES_PER_LIST = 200_000;

export interface KeptWorktree {
  /** Folder name; what a discard names. */
  id: string;
  projectRoot: string;
  path: string;
  /** `kept`: recorded when a merge left something out. `found`: a folder without any record. */
  origin: "kept" | "found";
  keptAt: string;
  sessionId?: string;
  agentId?: string;
  reasons: KeptReason[];
  sizeBytes: number;
  /** False when the folder was too large to size completely: `sizeBytes` is a lower bound. */
  sizeComplete: boolean;
}

export type DiscardKeptWorktreeResult =
  { success: true; alreadyGone?: true } | { success: false; code: "running" | "not_kept" };

/** The roots themselves and every git worktree registered in their repositories. */
async function searchedRoots(roots: readonly string[]): Promise<string[]> {
  const found = new Set<string>();
  const add = (root: string): void => {
    if (existsSync(root)) found.add(realpathSync(root));
  };
  for (const root of roots) {
    add(root);
    if (!existsSync(path.join(root, ".git"))) continue;
    try {
      const { stdout } = await hostGitBuffer(["worktree", "list", "--porcelain"], {
        cwd: root,
        maxBuffer: 16 * 1024 * 1024
      });
      for (const line of Buffer.from(stdout).toString("utf8").split("\n")) {
        if (line.startsWith("worktree ")) add(line.slice("worktree ".length).trim());
      }
    } catch (error) {
      noteSuppressedError("sub-agent-kept-worktrees.roots", error, "probe");
    }
  }
  return [...found];
}

/** The worktree's folder when it is a real directory where its name says, else null. */
function ownFolder(root: string, name: string): string | null {
  const folder = path.join(worktreesDir(root), name);
  if (!existsSync(folder) || !lstatSync(folder).isDirectory()) return null;
  return realpathSync(folder) === folder ? folder : null;
}

/** A folder git made as a worktree has a `.git` file, not a directory. */
function isGitWorktree(folder: string): boolean {
  const marker = path.join(folder, ".git");
  return existsSync(marker) && lstatSync(marker).isFile();
}

function worktreeNames(root: string): string[] {
  const dir = worktreesDir(root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => WORKTREE_NAME_RE.test(name));
}

/** What the list says about one folder, or null when it is not one the user decides about. */
function listable(
  root: string,
  name: string
): Omit<KeptWorktree, "sizeBytes" | "sizeComplete"> | null {
  const folder = ownFolder(root, name);
  if (!folder) return null;
  const record = readKeptRecord(root, name);
  const base = { id: name, projectRoot: root, path: folder };
  if (record) return { ...base, origin: "kept", ...record };
  if (hasOwnerRecord(root, name) || !isGitWorktree(folder)) return null;
  const keptAt = lstatSync(folder).mtime.toISOString();
  return { ...base, origin: "found", keptAt, reasons: [] };
}

/** Bytes of the regular files under `folder`; links are not followed. */
async function folderSize(
  folder: string,
  budget: { entries: number }
): Promise<{ sizeBytes: number; sizeComplete: boolean }> {
  let sizeBytes = 0;
  let sizeComplete = true;
  let own = MAX_SIZED_ENTRIES;
  const pending = [folder];
  while (pending.length > 0) {
    const current = pending.pop()!;
    try {
      for await (const entry of await opendir(current)) {
        if (own <= 0 || budget.entries <= 0) return { sizeBytes, sizeComplete: false };
        own -= 1;
        budget.entries -= 1;
        const child = path.join(current, entry.name);
        if (entry.isDirectory()) pending.push(child);
        else if (entry.isFile()) sizeBytes += (await lstat(child)).size;
      }
    } catch (error) {
      noteSuppressedError("sub-agent-kept-worktrees.size", error, "probe");
      sizeComplete = false;
    }
  }
  return { sizeBytes, sizeComplete };
}

/** Kept worktrees under `roots`, newest first. Records of folders that are gone are dropped. */
export async function listKeptWorktrees(roots: readonly string[]): Promise<KeptWorktree[]> {
  const entries: Array<Omit<KeptWorktree, "sizeBytes" | "sizeComplete">> = [];
  for (const root of await searchedRoots(roots)) {
    for (const name of listKeptMarkers(root)) {
      if (!existsSync(path.join(worktreesDir(root), name))) forgetWorktreeOwner(root, name);
    }
    for (const name of worktreeNames(root)) {
      const entry = listable(root, name);
      if (entry) entries.push(entry);
    }
  }
  entries.sort((a, b) => b.keptAt.localeCompare(a.keptAt));
  const budget = { entries: MAX_SIZED_ENTRIES_PER_LIST };
  const sized: KeptWorktree[] = [];
  for (const entry of entries) {
    sized.push({ ...entry, ...(await folderSize(entry.path, budget)) });
  }
  return sized;
}

/**
 * Remove one kept worktree with its registration, branch and record. Refuses a
 * worktree a sub-agent may still work in and anything the list would not show;
 * a worktree that is already gone is a success.
 */
export async function discardKeptWorktree(
  roots: readonly string[],
  id: string
): Promise<DiscardKeptWorktreeResult> {
  if (!WORKTREE_NAME_RE.test(id)) return { success: false, code: "not_kept" };
  const searched = await searchedRoots(roots);
  const root = searched.find((candidate) => existsSync(path.join(worktreesDir(candidate), id)));
  if (!root) {
    for (const candidate of searched) {
      if (readKeptRecord(candidate, id)) await removeWorktree(candidate, id);
    }
    return { success: true, alreadyGone: true };
  }
  if (isWorktreeRunning(root, id)) return { success: false, code: "running" };
  if (!listable(root, id)) return { success: false, code: "not_kept" };
  await removeWorktree(root, id);
  return { success: true };
}

/** The removal a merged run uses. */
async function removeWorktree(root: string, name: string): Promise<void> {
  await removeSubAgentWorktree({
    repoRoot: root,
    root: path.join(worktreesDir(root), name),
    branch: `mokun/${name}`,
    baseCommit: ""
  });
}
