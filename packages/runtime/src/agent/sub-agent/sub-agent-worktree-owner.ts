/**
 * Who a sub-agent worktree belongs to, kept beside the worktree — never in its
 * working copy, so neither file can show up in the sub-agent's diff or be
 * merged back:
 *
 *   <home>/subagent-<id>.owner.json  { pid, startTime?, run? }
 *   <home>/subagent-<id>.unmerged.json   KeptRecord
 *
 * The home is the project's folder for such copies (`session-worktree-homes.ts`).
 * A worktree that lies in the older home, inside the project, is read there.
 *
 * The owner record is written before the worktree exists and names the runtime
 * process that made it (`startTime` = `ps -o lstart=`, which a recycled pid
 * does not share). The kept marker says the worktree holds unmerged work: a
 * kept worktree is never swept. A worktree with no owner record predates the
 * record and is never attributed to anyone.
 */

import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import { KEPT_COPY_SUFFIX, subAgentWorktreeHomes } from "../../tools/session-worktree-homes.js";
import { writeFileAtomic } from "../../utils/atomic-write.js";
import { isPidRunning, readPidStartTime } from "../../utils/process-identity.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const OWNER_SUFFIX = ".owner.json";

/** The conversation and sub-agent a worktree was made for. */
export interface WorktreeRun {
  sessionId?: string;
  agentId?: string;
}

interface WorktreeOwner {
  pid: number;
  startTime?: string;
  run?: WorktreeRun;
}

/** Why one entry of a kept worktree was not merged; `reason` is a `SubAgentMergeConflictReason`. */
export interface KeptReason {
  path: string;
  reason?: string;
  detail?: string;
}

/** What is known about a kept worktree, written the moment it is kept. */
export interface KeptRecord {
  keptAt: string;
  /** The conversation and the sub-agent whose run made the worktree. */
  sessionId?: string;
  agentId?: string;
  reasons: KeptReason[];
}

export interface OwnedWorktree {
  /** Folder name in its home (`subagent-<id>`). */
  name: string;
  owner: WorktreeOwner;
  kept: boolean;
}

const lies = (home: string, name: string): boolean =>
  ["", OWNER_SUFFIX, KEPT_COPY_SUFFIX].some((suffix) =>
    existsSync(path.join(home, `${name}${suffix}`))
  );

/** Where the worktree `name` lies or, when there is none yet, where it goes. */
export function worktreeFolder(repoRoot: string, name: string): string {
  const homes = subAgentWorktreeHomes(repoRoot);
  return path.join(homes.find((home) => lies(home, name)) ?? homes[0]!, name);
}

/** What lies in the project's homes: worktrees and the files beside them. */
export function worktreeHomeEntries(repoRoot: string): string[] {
  return subAgentWorktreeHomes(repoRoot).flatMap((home) =>
    existsSync(home) ? readdirSync(home) : []
  );
}

function sidecar(repoRoot: string, name: string, suffix: string): string {
  return `${worktreeFolder(repoRoot, name)}${suffix}`;
}

export function writeWorktreeOwner(repoRoot: string, name: string, run: WorktreeRun): void {
  const startTime = readPidStartTime(process.pid);
  const owner: WorktreeOwner = { pid: process.pid, ...(startTime ? { startTime } : {}), run };
  writeFileAtomic(sidecar(repoRoot, name, OWNER_SUFFIX), JSON.stringify(owner));
}

export function markWorktreeKept(repoRoot: string, name: string, record: KeptRecord): void {
  writeFileAtomic(sidecar(repoRoot, name, KEPT_COPY_SUFFIX), JSON.stringify(record));
}

function isKeptReason(value: unknown): value is KeptReason {
  return typeof (value as Partial<KeptReason> | null)?.path === "string";
}

/**
 * The record of a kept worktree, or undefined when it is not marked kept. A
 * marker that names paths only, or cannot be read, still marks the worktree:
 * it is dated by the marker file.
 */
export function readKeptRecord(repoRoot: string, name: string): KeptRecord | undefined {
  const file = sidecar(repoRoot, name, KEPT_COPY_SUFFIX);
  if (!existsSync(file)) return undefined;
  let stored: Partial<KeptRecord> & { paths?: unknown } = {};
  try {
    stored = (JSON.parse(readFileSync(file, "utf8")) ?? {}) as typeof stored;
  } catch (error) {
    noteSuppressedError("sub-agent-worktree-owner.readKeptRecord", error, "probe");
  }
  const paths = Array.isArray(stored.paths) ? stored.paths : [];
  return {
    keptAt: typeof stored.keptAt === "string" ? stored.keptAt : statSync(file).mtime.toISOString(),
    ...(typeof stored.sessionId === "string" ? { sessionId: stored.sessionId } : {}),
    ...(typeof stored.agentId === "string" ? { agentId: stored.agentId } : {}),
    reasons: Array.isArray(stored.reasons)
      ? stored.reasons.filter(isKeptReason)
      : paths.filter((entry) => typeof entry === "string").map((entry) => ({ path: entry }))
  };
}

/** Names of the worktrees marked kept, whether or not their folder still exists. */
export function listKeptMarkers(repoRoot: string): string[] {
  return worktreeHomeEntries(repoRoot)
    .filter((file) => file.endsWith(KEPT_COPY_SUFFIX))
    .map((file) => file.slice(0, -KEPT_COPY_SUFFIX.length));
}

/** The folders of the copies kept for one conversation: what its agent reads to merge them. */
export function keptWorktreeFolders(repoRoot: string, sessionId: string): string[] {
  return listKeptMarkers(repoRoot)
    .filter((name) => readKeptRecord(repoRoot, name)?.sessionId === sessionId)
    .map((name) => worktreeFolder(repoRoot, name))
    .filter((folder) => existsSync(folder));
}

/**
 * Whether a sub-agent may still be working in the worktree: it has an owner
 * record, no kept marker, and its owner is not provably gone. An owner record
 * that cannot be read counts as running.
 */
export function isWorktreeRunning(repoRoot: string, name: string): boolean {
  const file = sidecar(repoRoot, name, OWNER_SUFFIX);
  if (!existsSync(file) || existsSync(sidecar(repoRoot, name, KEPT_COPY_SUFFIX))) return false;
  const owner = readOwner(file);
  return !owner || !isWorktreeOwnerGone(owner);
}

export function hasOwnerRecord(repoRoot: string, name: string): boolean {
  return existsSync(sidecar(repoRoot, name, OWNER_SUFFIX));
}

/** Drop both files once the worktree they describe is gone. */
export function forgetWorktreeOwner(repoRoot: string, name: string): void {
  for (const suffix of [OWNER_SUFFIX, KEPT_COPY_SUFFIX]) {
    rmSync(sidecar(repoRoot, name, suffix), { force: true });
  }
}

function readRun(raw: WorktreeRun): WorktreeRun {
  return {
    ...(typeof raw.sessionId === "string" ? { sessionId: raw.sessionId } : {}),
    ...(typeof raw.agentId === "string" ? { agentId: raw.agentId } : {})
  };
}

function readOwner(file: string): WorktreeOwner | undefined {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    const record = raw as Partial<WorktreeOwner> | null;
    if (!record || !Number.isInteger(record.pid) || (record.pid as number) <= 0) return undefined;
    return {
      pid: record.pid as number,
      ...(typeof record.startTime === "string" ? { startTime: record.startTime } : {}),
      ...(record.run ? { run: readRun(record.run) } : {})
    };
  } catch (error) {
    noteSuppressedError("sub-agent-worktree-owner.readOwner", error, "probe");
    return undefined;
  }
}

/** Every worktree with a readable owner record. */
export function listOwnedWorktrees(repoRoot: string): OwnedWorktree[] {
  const owned: OwnedWorktree[] = [];
  for (const file of worktreeHomeEntries(repoRoot)) {
    if (!file.startsWith("subagent-") || !file.endsWith(OWNER_SUFFIX)) continue;
    const name = file.slice(0, -OWNER_SUFFIX.length);
    const owner = readOwner(sidecar(repoRoot, name, OWNER_SUFFIX));
    if (owner)
      owned.push({ name, owner, kept: existsSync(sidecar(repoRoot, name, KEPT_COPY_SUFFIX)) });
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
