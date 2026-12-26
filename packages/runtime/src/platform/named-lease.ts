import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

import { decideReap, readPidStartTimeAsync } from "./lockfile.js";
import { processIsAlive } from "./process-liveness.js";

// ── Named exclusive lease ───────────────────────────────────────────────────
// A lease for one named job (the agent scheduler, per config dir or workspace)
// held by at most one process. The same identity rules as the runtime lease:
// the owner records its pid, its start time and a heartbeat, and a contender
// asks `decideReap` — a dead owner, a recycled pid and a silent heartbeat all
// end the lease; a fresh heartbeat of a proven process never does.

export interface NamedLease {
  /** True when this process owns the lease after the call (refreshes the heartbeat). */
  tryAcquire(): boolean;
  release(): void;
}

export interface NamedLeaseOptions {
  /** An owner whose heartbeat is older than this is replaced even if its process lives. */
  staleMs: number;
  pid?: number;
  now?: () => number;
  isAlive?: (pid: number) => boolean;
  readStart?: (pid: number) => string | undefined;
}

interface LeaseDoc {
  pid: number;
  heartbeatAt: number;
  pidStartTime?: string;
}

function readLeaseDoc(file: string): LeaseDoc | null {
  try {
    const doc = JSON.parse(readFileSync(file, "utf8")) as Partial<LeaseDoc>;
    return typeof doc.pid === "number" && typeof doc.heartbeatAt === "number"
      ? {
          pid: doc.pid,
          heartbeatAt: doc.heartbeatAt,
          ...(typeof doc.pidStartTime === "string" ? { pidStartTime: doc.pidStartTime } : {})
        }
      : null;
  } catch (error) {
    noteSuppressedError("named-lease.readLeaseDoc", error, "probe");
    return null;
  }
}

function mtimeOf(file: string): number {
  try {
    return statSync(file).mtimeMs;
  } catch (error) {
    noteSuppressedError("named-lease.mtimeOf", error, "probe");
    return 0;
  }
}

/** Creates the lease file only if nobody holds one there (`wx` is atomic: one contender wins). */
function createLeaseExclusive(file: string, text: string): boolean {
  try {
    writeFileSync(file, text, { flag: "wx", mode: 0o600 });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      noteSuppressedError("named-lease.createLeaseExclusive", error, "best-effort");
    }
    return false;
  }
}

/**
 * Takes over a lease judged stale. The stale file is renamed away first — only
 * one contender's rename finds it — and what was moved is checked against what
 * was judged stale: a lease renewed in between is put back.
 */
function takeOverLease(
  file: string,
  stale: LeaseDoc | null,
  judgedMtime: number,
  pid: number,
  text: string
): boolean {
  const moved = `${file}.${pid}.${process.hrtime.bigint().toString(36)}.stale`;
  try {
    renameSync(file, moved);
  } catch (error) {
    noteSuppressedError("named-lease.takeOverLease", error, "probe");
    return false;
  }
  const taken = readLeaseDoc(moved);
  try {
    // A heartbeat that landed between the judgement and the rename changed the content or the mtime.
    if (
      taken?.pid !== stale?.pid ||
      taken?.heartbeatAt !== stale?.heartbeatAt ||
      mtimeOf(moved) !== judgedMtime
    ) {
      if (!existsSync(file)) renameSync(moved, file);
      return false;
    }
    unlinkSync(moved);
  } catch (error) {
    noteSuppressedError("named-lease.takeOverLease", error, "best-effort");
  }
  if (!createLeaseExclusive(file, text)) return false;
  // The owner's own heartbeat may rename over a lease created in this gap: it holds if it is still ours.
  return readLeaseDoc(file)?.pid === pid;
}

/** The owner-identity probe of a lease: a process start time, memoized for one lease window. */
function startTimeReader(
  options: NamedLeaseOptions,
  now: () => number
): (pid: number) => string | undefined {
  // `ps` never blocks a tick: without an injected probe the start time is read in the background and
  // used from the next tick on (until then an owner's identity is unproven, which only ever drops a stale file).
  // A start time is reused for one lease window; inside it a recycled pid still has a fresh heartbeat to yield to.
  const startMemo = new Map<number, { value: string | undefined; until: number }>();
  const reading = new Set<number>();
  return (target) => {
    const known = startMemo.get(target);
    if (known && known.until > now()) return known.value;
    if (options.readStart) {
      const value = options.readStart(target);
      startMemo.set(target, { value, until: now() + options.staleMs });
      return value;
    }
    if (!reading.has(target)) {
      reading.add(target);
      void readPidStartTimeAsync(target).then((value) => {
        startMemo.set(target, { value, until: now() + options.staleMs });
        reading.delete(target);
      });
    }
    return undefined;
  };
}

export function createNamedLease(file: string, options: NamedLeaseOptions): NamedLease {
  const pid = options.pid ?? process.pid;
  const now = options.now ?? Date.now;
  const isAlive = options.isAlive ?? processIsAlive;
  const readStart = startTimeReader(options, now);
  // The identity this process claims; kept once it is known.
  let ownStart: string | undefined;
  const textAt = (heartbeatAt: number): string => {
    ownStart ??= readStart(pid);
    return JSON.stringify({ pid, heartbeatAt, ...(ownStart ? { pidStartTime: ownStart } : {}) });
  };
  readStart(pid);
  return {
    tryAcquire() {
      try {
        mkdirSync(path.dirname(file), { recursive: true });
      } catch (error) {
        noteSuppressedError("named-lease.namedLease.mkdir", error, "best-effort");
        return false;
      }
      const text = textAt(now());
      if (createLeaseExclusive(file, text)) return true;
      const held = readLeaseDoc(file);
      const judgedMtime = mtimeOf(file);
      if (held?.pid === pid) {
        // Our own lease: the heartbeat. Ownership is checked again right before the write.
        if (readLeaseDoc(file)?.pid !== pid) return false;
        try {
          const tmp = `${file}.${pid}.tmp`;
          writeFileSync(tmp, text, { mode: 0o600 });
          renameSync(tmp, file);
        } catch (error) {
          noteSuppressedError("named-lease.namedLease.heartbeat", error, "best-effort");
          return false;
        }
        return readLeaseDoc(file)?.pid === pid;
      }
      if (held) {
        const verdict = decideReap(held, {
          now: now(),
          selfPid: pid,
          isAlive,
          readStart,
          staleMs: options.staleMs
        });
        // Only a lease is at stake here, never a signal: an unproven identity with a silent heartbeat ends it too.
        if (verdict === "yield-live") return false;
      } else if (Date.now() - judgedMtime < options.staleMs) {
        // Unreadable: being written right now, or damaged — damaged only once it is old.
        return false;
      }
      return takeOverLease(file, held, judgedMtime, pid, text);
    },
    release() {
      if (readLeaseDoc(file)?.pid !== pid) return;
      try {
        unlinkSync(file);
      } catch (error) {
        noteSuppressedError("named-lease.namedLease.release", error, "best-effort");
      }
    }
  };
}
