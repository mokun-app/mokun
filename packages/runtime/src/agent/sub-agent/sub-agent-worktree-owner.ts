/**
 * Who a sub-agent worktree belongs to, kept beside the worktree — never in its
 * working copy, so neither file can show up in the sub-agent's diff or be
 * merged back:
 *
 *   <repo>/.mokun/worktrees/subagent-<id>.owner.json  { pid, startTime? }
 *   <repo>/.mokun/worktrees/subagent-<id>.unmerged.json   { paths: string[] }
 *
 * The owner record is written before the worktree exists and names the runtime
 * process that made it (`startTime` = `ps -o lstart=`, which a recycled pid
 * does not share). The kept marker says the worktree holds unmerged work: a
 * kept worktree is never swept. A worktree with no owner record predates the
 * record and is never attributed to anyone.
 */

import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../../utils/atomic-write.js";
import { isPidRunning, readPidStartTime } from "../../utils/process-identity.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const OWNER_SUFFIX = ".owner.json";
const KEPT_SUFFIX = ".unmerged.json";

interface WorktreeOwner {
  pid: number;
  startTime?: string;
}

export interface OwnedWorktree {
  /** Folder name under `.mokun/worktrees` (`subagent-<id>`). */
  name: string;
  owner: WorktreeOwner;
  kept: boolean;
}

function worktreesDir(repoRoot: string): string {
  return path.join(repoRoot, ".mokun", "worktrees");
}

function sidecar(repoRoot: string, name: string, suffix: string): string {
  return path.join(worktreesDir(repoRoot), `${name}${suffix}`);
}

export function writeWorktreeOwner(repoRoot: string, name: string): void {
  const startTime = readPidStartTime(process.pid);
  const owner: WorktreeOwner = { pid: process.pid, ...(startTime ? { startTime } : {}) };
  writeFileAtomic(sidecar(repoRoot, name, OWNER_SUFFIX), JSON.stringify(owner));
}

export function markWorktreeKept(repoRoot: string, name: string, paths: string[]): void {
  writeFileAtomic(sidecar(repoRoot, name, KEPT_SUFFIX), JSON.stringify({ paths }));
}

/** Drop both files once the worktree they describe is gone. */
export function forgetWorktreeOwner(repoRoot: string, name: string): void {
  for (const suffix of [OWNER_SUFFIX, KEPT_SUFFIX]) {
    rmSync(sidecar(repoRoot, name, suffix), { force: true });
  }
}

function readOwner(file: string): WorktreeOwner | undefined {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    const record = raw as Partial<WorktreeOwner> | null;
    if (!record || !Number.isInteger(record.pid) || (record.pid as number) <= 0) return undefined;
    return {
      pid: record.pid as number,
      ...(typeof record.startTime === "string" ? { startTime: record.startTime } : {})
    };
  } catch (error) {
    noteSuppressedError("sub-agent-worktree-owner.readOwner", error, "probe");
    return undefined;
  }
}

/** Every worktree with a readable owner record. */
export function listOwnedWorktrees(repoRoot: string): OwnedWorktree[] {
  const dir = worktreesDir(repoRoot);
  if (!existsSync(dir)) return [];
  const owned: OwnedWorktree[] = [];
  for (const file of readdirSync(dir)) {
    if (!file.startsWith("subagent-") || !file.endsWith(OWNER_SUFFIX)) continue;
    const name = file.slice(0, -OWNER_SUFFIX.length);
    const owner = readOwner(path.join(dir, file));
    if (owner) owned.push({ name, owner, kept: existsSync(sidecar(repoRoot, name, KEPT_SUFFIX)) });
  }
  return owned;
}

/**
 * True only with proof: the pid is not running, or it runs with a different
 * start time than the record names (the pid was recycled). Unproven identity
 * (no recorded start time, `ps` unreadable) counts as alive.
 */
export function isWorktreeOwnerGone(owner: WorktreeOwner): boolean {
  if (!isPidRunning(owner.pid)) return true;
  if (!owner.startTime) return false;
  const current = readPidStartTime(owner.pid);
  return current !== undefined && current !== owner.startTime;
}
