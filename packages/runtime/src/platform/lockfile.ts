import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync, chmodSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { getRuntimeRunDir } from "@mokun/core";

import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";
import { readPidStartTime, readPidStartTimeAsync } from "../utils/process-identity.js";
import { canonicalizePath, hashWorkspace } from "../utils/canonical-path.js";

export function getRunDir(): string {
  return getRuntimeRunDir(os.homedir());
}

/**
 * Leases carry the IPC auth token: owner-only dir + 0600 files. Same-uid
 * sandboxed shells are kept out by the shell-sandbox read deny, not by mode.
 */
export function ensureRunDir(): string {
  const dir = getRunDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch (error) {
    // Best-effort: a pre-existing dir we cannot chmod still gets 0600 files.
    console.error(`[lockfile] could not restrict ${dir} to 0700: ${unknownErrorMessage(error)}`);
  }
  return dir;
}

/**
 * A lease is considered live only if its heartbeat was refreshed within this
 * window (three missed 15s beats). A live incumbent is never reaped — the boot
 * yields to it, which is what stops a test-host or a second
 * boot from killing a running session.
 * @provenance design
 */
export const HEARTBEAT_STALE_MS = 45_000;

export { readPidStartTime, readPidStartTimeAsync, canonicalizePath, hashWorkspace };

/** `owned`: ends with the process that started it. `clients`: ends itself once nothing needs it. */
export type RuntimeLifetime = "owned" | "clients";

/** What a runtime says about itself, for a client that wants to attach to it. */
export interface RuntimeLeaseFacts {
  /** New per start: tells a replaced runtime from the one a client held. */
  instanceId?: string;
  lifetime?: RuntimeLifetime;
  protocolVersion?: number;
  /** `MOKUN_OS_SHELL_SANDBOX_FLOOR` of the runtime; absent = none. */
  sandboxFloor?: string;
  features?: string[];
  /** The process that started it (an `owned` runtime ends with it). */
  parentPid?: number;
}

export interface LockfileData extends RuntimeLeaseFacts {
  port: number;
  pid: number;
  /** Process-group id — the runtime is its own group leader, so killing -pgid
   *  takes down the whole tree (MCP subprocesses, ephemeral static servers). */
  pgid: number;
  mode?: string;
  startedAt: number;
  // ── Lease fields (all optional so pre-lease files still read) ──
  /** `ps -o lstart=` at acquire time — guards against killing a recycled PID. */
  pidStartTime?: string;
  /** Shared secret, so a peer can make an authenticated /health handshake. */
  authToken?: string;
  /** Owning workspace hash (redundant with the filename, but self-describing). */
  workspaceHash?: string;
  /** Runtime build hash — drift between peers is surfaced, never silently killed. */
  buildHash?: string;
  /** Last heartbeat refresh; a fresh value marks the lease as a live incumbent. */
  heartbeatAt?: number;
  /** A chat or code runtime's phone listener (port, per-start token); only those modes carry it. */
  companionPort?: number;
  companionToken?: string;
  /** A code runtime's chats' status flags by session id (`code-session-activity.ts`); validated by its reader. */
  companionActivity?: Record<string, unknown>;
}

export interface LeaseInfo extends RuntimeLeaseFacts {
  authToken?: string;
  buildHash?: string;
  workspaceHash?: string;
  /** The chat or code runtime's phone listener; dropped for any other lease mode. */
  companionListener?: { port: number; token: string };
}

/** What a boot should do about an existing lease it found on disk. */
export type ReapDecision =
  "skip-self" | "remove-stale" | "reap" | "yield-live" | "pid-reused" | "identity-unproven";

/**
 * Decide the fate of a lease, purely, so the policy is unit-testable without
 * touching real processes. `isAlive`/`readStart` are injected liveness probes.
 *
 * - dead process → remove the stale file;
 * - alive but a different start time → the PID was reused, so only drop the
 *   file (killing it would hit an unrelated process — a real past incident);
 * - alive with a fresh heartbeat → a live incumbent: yield, never kill (this is
 *   the fix for a test-host boot terminating a running session);
 * - alive, heartbeat stale, start time recorded and read back equal → an orphan
 *   that stopped beating: reap it;
 * - alive, heartbeat stale, but identity unprovable (no recorded start time, or
 *   `ps` unavailable) → drop only the file: a signal could hit a recycled PID.
 */
export function decideReap(
  lease: Partial<LockfileData>,
  opts: {
    now: number;
    selfPid: number;
    isAlive: (pid: number) => boolean;
    readStart: (pid: number) => string | undefined;
    /** Heartbeat age after which a live owner is stale; defaults to the runtime lease window. */
    staleMs?: number;
  }
): ReapDecision {
  const pid = typeof lease.pid === "number" ? lease.pid : 0;
  if (!pid || pid === opts.selfPid) return "skip-self";
  if (!opts.isAlive(pid)) return "remove-stale";

  let identityProven = false;
  if (lease.pidStartTime) {
    const current = opts.readStart(pid);
    if (current && current !== lease.pidStartTime) return "pid-reused";
    identityProven = current === lease.pidStartTime;
  }

  const heartbeat = lease.heartbeatAt ?? lease.startedAt ?? 0;
  if (opts.now - heartbeat <= (opts.staleMs ?? HEARTBEAT_STALE_MS)) return "yield-live";
  return identityProven ? "reap" : "identity-unproven";
}

/**
 * The warm-runtime pool keeps one process per (workspace, mode). A single
 * `${hash}.json` file can only track one pid, so a second pooled runtime for
 * the same workspace silently orphans the first. Keying the lockfile by mode
 * keeps every pooled runtime independently tracked and reapable.
 */
export function lockfileName(workspaceHash: string, mode?: string): string {
  const safeMode = (mode ?? "default").replace(/[^a-z0-9_-]/gi, "");
  return `${workspaceHash}-${safeMode}.json`;
}

export function writeLockfile(
  workspaceHash: string,
  port: number,
  mode?: string,
  lease: LeaseInfo = {}
): void {
  const dir = ensureRunDir();
  const now = Date.now();
  const pidStartTime = readPidStartTime(process.pid);
  const { authToken, buildHash, companionListener, workspaceHash: _ownHash, ...facts } = lease;
  const data: LockfileData = {
    ...facts,
    port,
    pid: process.pid,
    // The Swift app makes the runtime its own process-group leader
    // (setpgid(childPid, childPid)), so pgid === pid. Storing it lets the
    // reaper kill the whole tree via kill(-pgid).
    pgid: process.pid,
    ...(mode ? { mode } : {}),
    startedAt: now,
    heartbeatAt: now,
    workspaceHash,
    ...(pidStartTime ? { pidStartTime } : {}),
    ...(authToken ? { authToken } : {}),
    ...(buildHash ? { buildHash } : {}),
    ...((mode === "chat" || mode === "code") && companionListener
      ? { companionPort: companionListener.port, companionToken: companionListener.token }
      : {})
  };
  const target = path.join(dir, lockfileName(workspaceHash, mode));
  try {
    writeLeaseFile(target, data);
  } catch {
    writeFileSync(target, JSON.stringify(data), { mode: 0o600 });
    try {
      chmodSync(target, 0o600);
    } catch (error) {
      noteSuppressedError("lockfile.writeLockfile", error);
    }
    safeUnlink(`${target}.${process.pid}.tmp`);
  }
}

/**
 * Atomic, owner-only lease write: a temp sibling renamed over the target, so a
 * peer reading the lease sees the old file or the new one, never a truncated one.
 */
export function writeLeaseFile(target: string, data: LockfileData): void {
  const tmp = `${target}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
  renameSync(tmp, target);
  chmodSync(target, 0o600);
}

/** The process a lease file names; undefined when it cannot be read. */
function readLeasePid(target: string): number | undefined {
  try {
    const { pid } = JSON.parse(readFileSync(target, "utf8")) as { pid?: unknown };
    return typeof pid === "number" ? pid : undefined;
  } catch (error) {
    noteSuppressedError("lockfile.readLeasePid", error, "probe");
    return undefined;
  }
}

/** Drops this process's lease; one a newer runtime of the same workspace wrote stays. */
export function deleteLockfile(workspaceHash: string, mode?: string): void {
  try {
    const target = path.join(getRunDir(), lockfileName(workspaceHash, mode));
    const owner = readLeasePid(target);
    if (owner === undefined || owner === process.pid) unlinkSync(target);
  } catch (error) {
    noteSuppressedError("lockfile.deleteLockfile", error);
  }
}

export function safeUnlink(p: string): void {
  try {
    unlinkSync(p);
  } catch (error) {
    noteSuppressedError("lockfile.safeUnlink", error, "probe");
  }
}
