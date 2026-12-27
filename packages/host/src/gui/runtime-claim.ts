// ── One runtime per (folder, mode) ─────────────────────────────────────────
// A start takes the boot lock, asks who already serves the folder and holds the lock until
// its own lease is written, so of two parallel boots exactly one wins.
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
  createNamedLease,
  ensureRunDir,
  HEARTBEAT_STALE_MS,
  LEASE_HEARTBEAT_MS,
  processIsAlive,
  readPidStartTime,
  readRuntimeLease,
  type LockfileData,
  type NamedLease
} from "@mokun/runtime";

import { inspectIncumbent, type HealthProbe, type Incumbent } from "./runtime-incumbent.js";

/**
 * How long a start waits for another boot of the same folder to finish: the apps' own
 * ready-line wait.
 * @provenance design
 */
const BOOT_LOCK_WAIT_MS = 90_000;
/**
 * How long a start waits for a runtime that is on its way out (same starter restarting it,
 * or one whose starter is gone): well past the apps' stop grace and the 3 s shutdown deadline.
 * @provenance design
 */
export const HANDOVER_WAIT_MS = 10_000;
/**
 * Pause between two looks at a lock or lease.
 * @provenance design
 */
const CLAIM_POLL_MS = 150;

export type RefusalCode = "runtime_already_running" | "runtime_starting";

/** What a refused start tells its caller; the token stays in the lease. */
export interface RefusedStart {
  code: RefusalCode;
  incumbent?: {
    [K in "pid" | "port" | "instanceId" | "lifetime" | "buildHash" | "protocolVersion"]?:
      LockfileData[K] | undefined;
  };
}

export type ClaimOutcome = { won: true; release: () => void } | ({ won: false } & RefusedStart);

export interface ClaimInput {
  workspaceHash: string;
  mode: string;
  /** The process that started this runtime; a restart by the same one waits for the old one. */
  starterPid: number;
  lockWaitMs?: number;
  handoverWaitMs?: number;
  probe?: HealthProbe;
}

function refusal(code: RefusalCode, lease: Partial<LockfileData> | null): ClaimOutcome {
  if (!lease?.pid || !lease.port) return { won: false, code };
  const { pid, port, instanceId, lifetime, buildHash, protocolVersion } = lease;
  return {
    won: false,
    code,
    incumbent: { pid, port, instanceId, lifetime, buildHash, protocolVersion }
  };
}

/** A runtime that stays: shared by its clients, or owned by another starter that is alive. */
function staysUp(incumbent: Incumbent, starterPid: number): boolean {
  if (incumbent.state !== "answering") return false;
  const { lifetime, parentPid } = incumbent.lease;
  if (lifetime === "clients") return true;
  return !!parentPid && parentPid !== starterPid && processIsAlive(parentPid);
}

/** Waits while the incumbent is leaving; null once the folder is free. */
async function awaitFolder(input: ClaimInput): Promise<ClaimOutcome | null> {
  const deadline = Date.now() + (input.handoverWaitMs ?? HANDOVER_WAIT_MS);
  for (;;) {
    const incumbent = await inspectIncumbent(input.workspaceHash, input.mode, input.probe);
    if (incumbent.state === "none") return null;
    if (staysUp(incumbent, input.starterPid) || Date.now() >= deadline) {
      return refusal("runtime_already_running", incumbent.lease);
    }
    await sleep(CLAIM_POLL_MS);
  }
}

async function acquireBootLock(lock: NamedLease, waitMs: number): Promise<boolean> {
  const deadline = Date.now() + waitMs;
  while (!lock.tryAcquire()) {
    if (Date.now() >= deadline) return false;
    await sleep(CLAIM_POLL_MS);
  }
  return true;
}

/** A lock in the run directory, kept fresh until released. */
export async function holdRunLock(name: string, waitMs: number): Promise<(() => void) | null> {
  const lock = createNamedLease(path.join(ensureRunDir(), name), {
    staleMs: HEARTBEAT_STALE_MS,
    readStart: readPidStartTime
  });
  if (!(await acquireBootLock(lock, waitMs))) return null;
  const beat = setInterval(() => lock.tryAcquire(), LEASE_HEARTBEAT_MS);
  beat.unref?.();
  return () => {
    clearInterval(beat);
    lock.release();
  };
}

/**
 * The right to become the runtime of (folder, mode). The winner releases once its lease is
 * written; a runtime that answers is never signalled.
 */
export async function claimRuntimeSlot(input: ClaimInput): Promise<ClaimOutcome> {
  const release = await holdRunLock(
    `${input.workspaceHash}-${input.mode}.boot.lock`,
    input.lockWaitMs ?? BOOT_LOCK_WAIT_MS
  );
  if (!release) {
    return refusal("runtime_starting", readRuntimeLease(input.workspaceHash, input.mode));
  }
  const refused = await awaitFolder(input);
  if (!refused) return { won: true, release };
  release();
  return refused;
}
