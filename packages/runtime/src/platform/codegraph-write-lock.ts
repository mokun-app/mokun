import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

import { processIsAlive } from "./process-liveness.js";

// ── Cross-process write lock ─────────────────────────────────────────────────
// One writer per project's codegraph DB. Two GUI runtimes (Mac + Tauri on the
// same repo, or a relaunch whose predecessor is still mid-sync) would
// otherwise collide in SQLite and freeze project switches. The lock is a pid
// file next to the DB; a caller out of its wait budget proceeds unlocked — a
// colliding sync is recoverable, a blocked project open is not. The holder's
// heartbeat refreshes `at` and proves only that the holding process is alive,
// not that its codegraph child progresses: a child gets its own time limit
// (`spawnCodegraph`), so a hung child cannot keep a live holder's lock. The
// age limit breaks a holder that stopped heartbeating, and only the owner's
// token releases the file. Breaking and releasing both go through the `.break`
// file, so neither can remove a lock another process just took.

// @provenance design
const CODEGRAPH_LOCK_POLL_MS = 250;
// @provenance design
const CODEGRAPH_LOCK_WAIT_BUDGET_MS = 60_000;
// @provenance design
const CODEGRAPH_LOCK_STALE_MS = 10 * 60_000;
// @provenance design
const CODEGRAPH_LOCK_HEARTBEAT_MS = 30_000;
/**
 * A breaker that died mid-break must not wedge breaking forever.
 * @provenance design
 */
const CODEGRAPH_BREAK_STALE_MS = 30_000;
/** The age at which the lock policy already calls a holder without progress dead. */
export const CODEGRAPH_CHILD_TIMEOUT_MS = CODEGRAPH_LOCK_STALE_MS;

interface CodegraphLock {
  pid: number;
  at: number;
  token?: string;
}

function codegraphLockPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, ".codegraph", "sync.lock");
}

function readCodegraphLock(lockPath: string): CodegraphLock | null {
  try {
    const raw = JSON.parse(fs.readFileSync(lockPath, "utf8")) as Partial<CodegraphLock>;
    if (typeof raw.pid !== "number" || typeof raw.at !== "number") return null;
    return {
      pid: raw.pid,
      at: raw.at,
      ...(typeof raw.token === "string" ? { token: raw.token } : {})
    };
  } catch (error) {
    noteSuppressedError("codegraph-write-lock.readCodegraphLock", error, "probe");
    return null;
  }
}

function codegraphLockIsStale(lock: CodegraphLock): boolean {
  if (!processIsAlive(lock.pid)) return true;
  return Date.now() - lock.at > CODEGRAPH_LOCK_STALE_MS;
}

function sameCodegraphLock(a: CodegraphLock, b: CodegraphLock): boolean {
  return a.pid === b.pid && a.at === b.at && a.token === b.token;
}

/**
 * Run `fn` while holding the exclusive `.break` file next to the lock; false
 * when another process holds it (a break file older than its stale limit is
 * removed for the next attempt). Every removal of a lock file happens here, so
 * two processes never remove each other's fresh lock.
 */
function underCodegraphBreakFile(lockPath: string, fn: () => void): boolean {
  const breakPath = `${lockPath}.break`;
  let fd: number;
  try {
    fd = fs.openSync(breakPath, "wx");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      try {
        if (Date.now() - fs.statSync(breakPath).mtimeMs > CODEGRAPH_BREAK_STALE_MS) {
          fs.unlinkSync(breakPath);
        }
      } catch (statError) {
        noteSuppressedError("codegraph-write-lock.underCodegraphBreakFile", statError, "probe");
      }
    } else {
      noteSuppressedError("codegraph-write-lock.underCodegraphBreakFile", error, "probe");
    }
    return false;
  }
  try {
    fn();
  } catch (error) {
    noteSuppressedError("codegraph-write-lock.underCodegraphBreakFile", error, "probe");
  } finally {
    fs.closeSync(fd);
    try {
      fs.unlinkSync(breakPath);
    } catch (unlinkError) {
      noteSuppressedError("codegraph-write-lock.underCodegraphBreakFile", unlinkError, "probe");
    }
  }
  return true;
}

/**
 * Remove the lock `seen` was read from. Two waiters that both saw the same
 * stale lock must not both break it: the second would delete the lock the
 * first just acquired, so the lock is re-read under the break file — one that
 * changed since is not stale anymore. Returns whether this caller held it.
 */
function breakStaleCodegraphLock(lockPath: string, seen: CodegraphLock): boolean {
  return underCodegraphBreakFile(lockPath, () => {
    const current = readCodegraphLock(lockPath);
    if (current && sameCodegraphLock(current, seen)) fs.unlinkSync(lockPath);
  });
}

/**
 * Release the lock carrying `token`; a holder that was broken as hung leaves
 * its successor's lock alone. Waits out a concurrent breaker (bounded by the
 * break file's own stale limit) so the check and the removal are one step.
 */
async function releaseCodegraphLock(lockPath: string, token: string): Promise<void> {
  const deadline = Date.now() + CODEGRAPH_BREAK_STALE_MS;
  const release = (): void => {
    if (readCodegraphLock(lockPath)?.token === token) fs.unlinkSync(lockPath);
  };
  while (!underCodegraphBreakFile(lockPath, release)) {
    if (Date.now() >= deadline) return;
    await new Promise((resolve) => setTimeout(resolve, CODEGRAPH_LOCK_POLL_MS));
  }
}

/** Rewrite `at` while the lock is still ours; a busy break file skips this beat. */
function refreshCodegraphLock(lockPath: string, token: string): void {
  underCodegraphBreakFile(lockPath, () => {
    if (readCodegraphLock(lockPath)?.token !== token) return;
    fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: Date.now(), token }));
  });
}

/** Exported for tests; product callers reach it via `runCodegraph`. */
export async function withCodegraphWriteLock<T>(
  workspaceRoot: string,
  fn: () => Promise<T>,
  options: { waitBudgetMs?: number; heartbeatMs?: number } = {}
): Promise<T> {
  const codegraphDir = path.join(workspaceRoot, ".codegraph");
  const lockPath = codegraphLockPath(workspaceRoot);
  const deadline = Date.now() + (options.waitBudgetMs ?? CODEGRAPH_LOCK_WAIT_BUDGET_MS);
  const token = randomUUID();

  try {
    fs.mkdirSync(codegraphDir, { recursive: true });
  } catch (error) {
    noteSuppressedError("codegraph-write-lock.withCodegraphWriteLock", error, "probe");
  }

  let acquired = false;
  for (;;) {
    try {
      const fd = fs.openSync(lockPath, "wx");
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now(), token }));
      fs.closeSync(fd);
      acquired = true;
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        noteSuppressedError("codegraph-write-lock.withCodegraphWriteLock", error, "probe");
        break; // unusable lock dir — run unlocked
      }
    }
    const held = readCodegraphLock(lockPath);
    if (held && codegraphLockIsStale(held) && breakStaleCodegraphLock(lockPath, held)) continue;
    if (Date.now() >= deadline) {
      console.warn(
        `[codegraph] write lock ${lockPath} still held after ${options.waitBudgetMs ?? CODEGRAPH_LOCK_WAIT_BUDGET_MS}ms — proceeding unlocked`
      );
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, CODEGRAPH_LOCK_POLL_MS));
  }

  const heartbeat = acquired
    ? setInterval(
        () => refreshCodegraphLock(lockPath, token),
        options.heartbeatMs ?? CODEGRAPH_LOCK_HEARTBEAT_MS
      )
    : null;
  heartbeat?.unref();
  try {
    return await fn();
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (acquired) await releaseCodegraphLock(lockPath, token);
  }
}
